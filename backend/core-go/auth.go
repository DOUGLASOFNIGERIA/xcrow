package main

import (
	"errors"
	"log"
	"net/http"
	"strings"
	"time"
)

const (
	accessTTL  = 2 * time.Hour
	refreshTTL = 30 * 24 * time.Hour
)

var errEmailTaken = errors.New("email already registered")

func validatePassword(pw string) error {
	if len(pw) < 10 {
		return errors.New("password must be at least 10 characters")
	}
	if len(pw) > 200 {
		return errors.New("password is too long")
	}
	hasLetter, hasDigit := false, false
	for _, c := range pw {
		if (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') {
			hasLetter = true
		}
		if c >= '0' && c <= '9' {
			hasDigit = true
		}
	}
	if !hasLetter || !hasDigit {
		return errors.New("password must contain a letter and a number")
	}
	return nil
}

// issueTokens must be called while holding the DB write lock (inside Mutate)
// or before the state is shared.
func (a *App) issueTokens(st *State, u *User) (string, string, error) {
	access, err := signJWT(a.cfg.JWTSecret, map[string]any{
		"sub": u.ID, "role": u.Role, "email": u.Email,
		"iat": time.Now().Unix(), "exp": time.Now().Add(accessTTL).Unix(),
	})
	if err != nil {
		return "", "", err
	}
	raw := randomHex(32)
	rt := &RefreshToken{
		ID: newID("rft"), UserID: u.ID, TokenHash: sha256Hex(raw),
		ExpiresAt: now().Add(refreshTTL), CreatedAt: now(),
	}
	st.RefreshTokens[rt.ID] = rt
	return access, raw, nil
}

func (a *App) authPayload(u *User, access, refresh string) map[string]any {
	return map[string]any{
		"user":         u.Public(),
		"accessToken":  access,
		"refreshToken": refresh,
		"expiresIn":    int(accessTTL.Seconds()),
	}
}

func findUserByEmail(st *State, email string) *User {
	for _, u := range st.Users {
		if u.Email == email {
			return u
		}
	}
	return nil
}

func (a *App) handleRegister(w http.ResponseWriter, r *http.Request) {
	if !a.limiter.Allow("register:"+clientIP(r), 10, time.Minute) {
		writeError(w, 429, "rate_limited", "Too many attempts. Try again shortly.")
		return
	}
	var req struct {
		Name     string `json:"name"`
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	name := strings.TrimSpace(req.Name)
	email := normalizeEmail(req.Email)
	if len(name) < 2 || len(name) > 60 {
		writeError(w, 422, "invalid_name", "Name must be 2-60 characters.")
		return
	}
	if !isEmail(email) {
		writeError(w, 422, "invalid_email", "Enter a valid email address.")
		return
	}
	if err := validatePassword(req.Password); err != nil {
		writeError(w, 422, "weak_password", err.Error())
		return
	}
	hash, err := hashPassword(req.Password)
	if err != nil {
		writeError(w, 500, "internal", "Could not secure your password.")
		return
	}

	var created *User
	err = a.db.Mutate(func(st *State) error {
		if findUserByEmail(st, email) != nil {
			return errEmailTaken
		}
		u := &User{
			ID: newID("usr"), Email: email, Name: name, PasswordHash: hash,
			Role: "user", AvatarColor: avatarColorFor(email), EmailVerified: false,
			VerificationCode: randomCode(), KYCStatus: "none", TrustPoints: 10,
			CreatedAt: now(),
		}
		if email == a.cfg.AdminEmail {
			u.Role = "admin"
			u.TrustPoints = 80
			u.KYCStatus = "verified"
		}
		st.Users[u.ID] = u
		created = u
		// Link escrows that were waiting for this email as seller.
		for _, e := range st.Escrows {
			if e.SellerID == "" && strings.EqualFold(e.SellerEmail, email) {
				e.SellerID = u.ID
				e.UpdatedAt = now()
				e.Timeline = append(e.Timeline, TimelineEvent{
					ID: newID("evt"), Type: "participant_joined", ActorID: u.ID,
					ActorName: u.Name, Message: "Seller joined XCROW and was linked to this escrow.",
					At: now(),
				})
				a.notify(st, u.ID, "escrow", "Escrow linked",
					"You were added to escrow "+e.Reference+" as the seller.", e.ID)
				if buyer := st.Users[e.BuyerID]; buyer != nil {
					a.notify(st, buyer.ID, "escrow", "Seller joined",
						e.SellerEmail+" joined XCROW for escrow "+e.Reference+".", e.ID)
				}
			}
		}
		return nil
	})
	if errors.Is(err, errEmailTaken) {
		writeError(w, 409, "email_taken", "An account with this email already exists.")
		return
	}
	if err != nil {
		writeError(w, 500, "internal", "Could not create your account.")
		return
	}

	if _, err := a.ledger.InitWallet(created.ID); err != nil {
		log.Printf("wallet init failed for %s: %v", created.ID, err)
	}

	writeJSON(w, 201, map[string]any{
		"user":                 created.Public(),
		"requiresVerification": true,
		"devCode":              created.VerificationCode,
	})
}

func (a *App) handleVerifyEmail(w http.ResponseWriter, r *http.Request) {
	if !a.limiter.Allow("verify:"+clientIP(r), 15, time.Minute) {
		writeError(w, 429, "rate_limited", "Too many attempts. Try again shortly.")
		return
	}
	var req struct {
		Email string `json:"email"`
		Code  string `json:"code"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	email := normalizeEmail(req.Email)
	var payload map[string]any
	err := a.db.Mutate(func(st *State) error {
		u := findUserByEmail(st, email)
		if u == nil {
			return errors.New("Account not found.")
		}
		if u.EmailVerified {
			// Idempotent: still sign the user in.
		} else if strings.TrimSpace(req.Code) != u.VerificationCode {
			return errors.New("That verification code is incorrect.")
		}
		u.EmailVerified = true
		u.VerificationCode = ""
		u.TrustPoints += 15
		access, refresh, err := a.issueTokens(st, u)
		if err != nil {
			return err
		}
		payload = a.authPayload(u, access, refresh)
		return nil
	})
	if err != nil {
		writeError(w, 422, "verification_failed", err.Error())
		return
	}
	writeJSON(w, 200, payload)
}

func (a *App) handleLogin(w http.ResponseWriter, r *http.Request) {
	if !a.limiter.Allow("login:"+clientIP(r), 20, time.Minute) {
		writeError(w, 429, "rate_limited", "Too many sign-in attempts. Try again shortly.")
		return
	}
	var req struct {
		Email    string `json:"email"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	email := normalizeEmail(req.Email)

	var id, hash string
	var twoFA bool
	var verified bool
	var devCode string
	_ = a.db.Read(func(st *State) error {
		if u := findUserByEmail(st, email); u != nil {
			id, hash, twoFA, verified, devCode = u.ID, u.PasswordHash, u.TwoFAEnabled, u.EmailVerified, u.VerificationCode
		}
		return nil
	})
	if id == "" || !verifyPassword(req.Password, hash) {
		writeError(w, 401, "invalid_credentials", "Email or password is incorrect.")
		return
	}

	if twoFA {
		challenge := &LoginChallenge{ID: newID("chl"), UserID: id, Code: randomCode(), ExpiresAt: now().Add(10 * time.Minute)}
		_ = a.db.Mutate(func(st *State) error {
			st.Challenges[challenge.ID] = challenge
			return nil
		})
		writeJSON(w, 200, map[string]any{
			"twoFactorRequired": true,
			"challengeId":       challenge.ID,
			"devCode":           challenge.Code,
		})
		return
	}

	var payload map[string]any
	err := a.db.Mutate(func(st *State) error {
		u := st.Users[id]
		if u == nil {
			return errors.New("Account not found.")
		}
		ts := now()
		u.LastLoginAt = &ts
		access, refresh, err := a.issueTokens(st, u)
		if err != nil {
			return err
		}
		payload = a.authPayload(u, access, refresh)
		payload["requiresVerification"] = !u.EmailVerified
		if !u.EmailVerified {
			payload["devCode"] = devCode
		}
		return nil
	})
	if err != nil {
		writeError(w, 500, "internal", err.Error())
		return
	}
	_ = verified
	writeJSON(w, 200, payload)
}

func (a *App) handleVerify2FA(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ChallengeID string `json:"challengeId"`
		Code        string `json:"code"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	var payload map[string]any
	err := a.db.Mutate(func(st *State) error {
		ch := st.Challenges[req.ChallengeID]
		if ch == nil || now().After(ch.ExpiresAt) {
			return errors.New("This verification session expired.")
		}
		ch.Attempts++
		if ch.Attempts > 5 {
			delete(st.Challenges, ch.ID)
			return errors.New("Too many attempts. Sign in again.")
		}
		if strings.TrimSpace(req.Code) != ch.Code {
			return errors.New("That code is incorrect.")
		}
		u := st.Users[ch.UserID]
		if u == nil {
			return errors.New("Account not found.")
		}
		delete(st.Challenges, ch.ID)
		ts := now()
		u.LastLoginAt = &ts
		access, refresh, err := a.issueTokens(st, u)
		if err != nil {
			return err
		}
		payload = a.authPayload(u, access, refresh)
		return nil
	})
	if err != nil {
		writeError(w, 401, "invalid_code", err.Error())
		return
	}
	writeJSON(w, 200, payload)
}

func (a *App) handleRefresh(w http.ResponseWriter, r *http.Request) {
	var req struct {
		RefreshToken string `json:"refreshToken"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	hash := sha256Hex(req.RefreshToken)
	var payload map[string]any
	err := a.db.Mutate(func(st *State) error {
		var found *RefreshToken
		for _, rt := range st.RefreshTokens {
			if rt.TokenHash == hash {
				found = rt
				break
			}
		}
		if found == nil || found.Revoked || now().After(found.ExpiresAt) {
			return errors.New("Session expired. Please sign in again.")
		}
		found.Revoked = true
		u := st.Users[found.UserID]
		if u == nil {
			return errors.New("Account not found.")
		}
		access, refresh, err := a.issueTokens(st, u)
		if err != nil {
			return err
		}
		payload = a.authPayload(u, access, refresh)
		return nil
	})
	if err != nil {
		writeError(w, 401, "session_expired", err.Error())
		return
	}
	writeJSON(w, 200, payload)
}

func (a *App) handleLogout(w http.ResponseWriter, r *http.Request) {
	var req struct {
		RefreshToken string `json:"refreshToken"`
	}
	_ = decodeJSON(r, &req)
	if req.RefreshToken != "" {
		hash := sha256Hex(req.RefreshToken)
		_ = a.db.Mutate(func(st *State) error {
			for _, rt := range st.RefreshTokens {
				if rt.TokenHash == hash {
					rt.Revoked = true
				}
			}
			return nil
		})
	}
	writeJSON(w, 200, map[string]any{"ok": true})
}

func (a *App) handleMe(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	// Lazy KYC completion: a pending check verifies after a short delay,
	// simulating an asynchronous provider callback.
	var refreshed *User
	_ = a.db.Mutate(func(st *State) error {
		cur := st.Users[u.ID]
		if cur == nil {
			return nil
		}
		if cur.KYCStatus == "pending" && cur.KYCSubmittedAt != nil && time.Since(*cur.KYCSubmittedAt) > 4*time.Second {
			cur.KYCStatus = "verified"
			cur.TrustPoints += 20
			refreshed = cur
		}
		return nil
	})
	if refreshed == nil {
		_ = a.db.Read(func(st *State) error {
			if cur := st.Users[u.ID]; cur != nil {
				cp := *cur
				refreshed = &cp
			}
			return nil
		})
	}
	if refreshed == nil {
		writeError(w, 404, "not_found", "Account not found.")
		return
	}
	writeJSON(w, 200, map[string]any{"user": refreshed.Public()})
}

func (a *App) handleUpdateMe(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	var req struct {
		Name        *string `json:"name"`
		AvatarColor *string `json:"avatarColor"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	var out *User
	err := a.db.Mutate(func(st *State) error {
		cur := st.Users[u.ID]
		if cur == nil {
			return errors.New("Account not found.")
		}
		if req.Name != nil {
			name := strings.TrimSpace(*req.Name)
			if len(name) < 2 || len(name) > 60 {
				return errors.New("Name must be 2-60 characters.")
			}
			cur.Name = name
		}
		if req.AvatarColor != nil && strings.HasPrefix(*req.AvatarColor, "#") && len(*req.AvatarColor) == 7 {
			cur.AvatarColor = *req.AvatarColor
		}
		cp := *cur
		out = &cp
		return nil
	})
	if err != nil {
		writeError(w, 422, "update_failed", err.Error())
		return
	}
	writeJSON(w, 200, map[string]any{"user": out.Public()})
}

func (a *App) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	var req struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	var hash string
	_ = a.db.Read(func(st *State) error {
		if cur := st.Users[u.ID]; cur != nil {
			hash = cur.PasswordHash
		}
		return nil
	})
	if !verifyPassword(req.CurrentPassword, hash) {
		writeError(w, 401, "invalid_password", "Current password is incorrect.")
		return
	}
	if err := validatePassword(req.NewPassword); err != nil {
		writeError(w, 422, "weak_password", err.Error())
		return
	}
	newHash, err := hashPassword(req.NewPassword)
	if err != nil {
		writeError(w, 500, "internal", "Could not update password.")
		return
	}
	_ = a.db.Mutate(func(st *State) error {
		cur := st.Users[u.ID]
		cur.PasswordHash = newHash
		// Revoke other sessions.
		for _, rt := range st.RefreshTokens {
			if rt.UserID == u.ID {
				rt.Revoked = true
			}
		}
		return nil
	})
	writeJSON(w, 200, map[string]any{"ok": true, "message": "Password updated. Other sessions were signed out."})
}

func (a *App) handleToggle2FA(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	var req struct {
		Enabled  bool   `json:"enabled"`
		Password string `json:"password"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	var hash string
	_ = a.db.Read(func(st *State) error {
		if cur := st.Users[u.ID]; cur != nil {
			hash = cur.PasswordHash
		}
		return nil
	})
	if !verifyPassword(req.Password, hash) {
		writeError(w, 401, "invalid_password", "Password is incorrect.")
		return
	}
	_ = a.db.Mutate(func(st *State) error {
		st.Users[u.ID].TwoFAEnabled = req.Enabled
		return nil
	})
	writeJSON(w, 200, map[string]any{"ok": true, "twoFAEnabled": req.Enabled})
}

func (a *App) handleSubmitKYC(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	var req struct {
		FullName     string `json:"fullName"`
		DocumentType string `json:"documentType"`
		Country      string `json:"country"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	if strings.TrimSpace(req.FullName) == "" {
		writeError(w, 422, "invalid_name", "Enter your full legal name.")
		return
	}
	_ = a.db.Mutate(func(st *State) error {
		cur := st.Users[u.ID]
		ts := now()
		cur.KYCStatus = "pending"
		cur.KYCSubmittedAt = &ts
		return nil
	})
	writeJSON(w, 202, map[string]any{"ok": true, "status": "pending", "message": "Identity check submitted. Verification usually completes in a few seconds in demo mode."})
}
