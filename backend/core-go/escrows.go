package main

import (
	"encoding/json"
	"errors"
	"log"
	"math/big"
	"net/http"
	"sort"
	"strings"
	"time"
)

var errNotFound = errors.New("not found")

func cloneEscrow(e *Escrow) *Escrow {
	b, err := json.Marshal(e)
	if err != nil {
		return e
	}
	var out Escrow
	if err := json.Unmarshal(b, &out); err != nil {
		return e
	}
	return &out
}

func (a *App) viewOf(st *State, e *Escrow, viewerID string) EscrowView {
	cp := cloneEscrow(e)
	v := EscrowView{Escrow: cp, Role: "observer"}
	if buyer := st.Users[e.BuyerID]; buyer != nil {
		v.Buyer = buyer.Public()
	}
	if seller := st.Users[e.SellerID]; seller != nil {
		p := seller.Public()
		v.Seller = &p
	}
	switch {
	case viewerID == e.BuyerID:
		v.Role = "buyer"
	case e.SellerID != "" && viewerID == e.SellerID:
		v.Role = "seller"
	case st.Users[viewerID] != nil && st.Users[viewerID].Role == "admin":
		v.Role = "admin"
	}
	return v
}

func addTimeline(e *Escrow, typ, actorID, actorName, msg string, meta map[string]any) {
	e.Timeline = append(e.Timeline, TimelineEvent{
		ID: newID("evt"), Type: typ, ActorID: actorID, ActorName: actorName,
		Message: msg, At: now(), Meta: meta,
	})
	e.UpdatedAt = now()
}

func (a *App) handleCreateEscrow(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	var req struct {
		SellerEmail   string `json:"sellerEmail"`
		Title         string `json:"title"`
		Description   string `json:"description"`
		Amount        string `json:"amount"`
		Currency      string `json:"currency"`
		DeadlineHours int    `json:"deadlineHours"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	code := strings.ToUpper(strings.TrimSpace(req.Currency))
	cur, ok := a.currencies[code]
	if !ok {
		writeError(w, 422, "unknown_currency", "That currency is not supported.")
		return
	}
	amountMinor, err := parseAmount(req.Amount, cur.Decimals)
	if err != nil {
		writeError(w, 422, "invalid_amount", err.Error())
		return
	}
	amount := formatMinor(amountMinor, cur.Decimals)
	usd := usdValue(amount, cur.USDPerUnit)
	if usd > 10_000_000 {
		writeError(w, 422, "amount_too_large", "Escrow amounts are capped at $10M equivalent in this demo.")
		return
	}
	sellerEmail := normalizeEmail(req.SellerEmail)
	if !isEmail(sellerEmail) {
		writeError(w, 422, "invalid_email", "Enter the counterparty's email address.")
		return
	}
	if sellerEmail == u.Email {
		writeError(w, 422, "invalid_counterparty", "You cannot be both sides of an escrow.")
		return
	}
	title := strings.TrimSpace(req.Title)
	desc := strings.TrimSpace(req.Description)
	if len(title) < 4 || len(title) > 120 {
		writeError(w, 422, "invalid_title", "Title must be 4-120 characters.")
		return
	}
	if len(desc) > 4000 {
		writeError(w, 422, "invalid_description", "Description is too long.")
		return
	}
	if req.DeadlineHours <= 0 || req.DeadlineHours > 24*90 {
		req.DeadlineHours = 24 * 7
	}

	var seller *User
	var priorEscrows, ageDays int
	_ = a.db.Read(func(st *State) error {
		seller = findUserByEmail(st, sellerEmail)
		ageDays = int(time.Since(u.CreatedAt).Hours() / 24)
		for _, e := range st.Escrows {
			if e.BuyerID == u.ID || e.SellerID == u.ID {
				priorEscrows++
			}
		}
		return nil
	})

	quote := a.quoteFee(RiskRequest{
		Amount: amount, Currency: code, Kind: cur.Kind, USDValue: usd,
		UserAgeDays: ageDays, PriorEscrows: priorEscrows,
		CounterpartyRegistered: seller != nil, DeadlineHours: req.DeadlineHours,
	})

	var out EscrowView
	err = a.db.Mutate(func(st *State) error {
		deadline := now().Add(time.Duration(req.DeadlineHours) * time.Hour)
		e := &Escrow{
			ID: newID("esc"), Reference: "XC-" + strings.ToUpper(randomHex(3)),
			CreatorID: u.ID, BuyerID: u.ID, SellerEmail: sellerEmail,
			Title: title, Description: desc, Amount: amount, Currency: code,
			Status: "awaiting_funds", FeeQuote: quote, DeadlineHours: req.DeadlineHours,
			DeadlineAt: &deadline, CreatedAt: now(), UpdatedAt: now(),
		}
		if seller != nil {
			e.SellerID = seller.ID
		}
		addTimeline(e, "created", u.ID, u.Name, "Escrow created for "+amount+" "+code+". Awaiting funding.", nil)
		st.Escrows[e.ID] = e
		if seller != nil {
			a.notify(st, seller.ID, "escrow", "New escrow assigned",
				u.Name+" opened "+e.Reference+" ("+amount+" "+code+") with you as seller.", e.ID)
			a.hub.Publish(seller.ID, Event{Type: "escrow.updated", Data: map[string]string{"escrowId": e.ID}, At: now()})
		}
		out = a.viewOf(st, e, u.ID)
		return nil
	})
	if err != nil {
		writeError(w, 500, "internal", "Could not create escrow.")
		return
	}
	writeJSON(w, 201, out)
}

func (a *App) handleListEscrows(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	status := r.URL.Query().Get("status")
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	var views []EscrowView
	_ = a.db.Read(func(st *State) error {
		for _, e := range st.Escrows {
			if u.Role != "admin" && e.BuyerID != u.ID && e.SellerID != u.ID {
				continue
			}
			if status != "" && status != "all" && e.Status != status {
				continue
			}
			if q != "" {
				hay := strings.ToLower(e.Title + " " + e.Description + " " + e.Reference + " " + e.SellerEmail + " " + e.Currency)
				if !strings.Contains(hay, q) {
					continue
				}
			}
			views = append(views, a.viewOf(st, e, u.ID))
		}
		return nil
	})
	sort.Slice(views, func(i, j int) bool { return views[i].UpdatedAt.After(views[j].UpdatedAt) })
	if views == nil {
		views = []EscrowView{}
	}
	writeJSON(w, 200, map[string]any{"escrows": views})
}

func (a *App) handleGetEscrow(w http.ResponseWriter, r *http.Request) {
	u := userFrom(r.Context())
	id := r.PathValue("id")
	var out *EscrowView
	var msgs []*Message
	_ = a.db.Read(func(st *State) error {
		e := st.Escrows[id]
		if e == nil {
			return errNotFound
		}
		if u.Role != "admin" && e.BuyerID != u.ID && e.SellerID != u.ID {
			return errors.New("forbidden")
		}
		v := a.viewOf(st, e, u.ID)
		out = &v
		for _, m := range st.Messages {
			if m.EscrowID == id {
				cp := *m
				msgs = append(msgs, &cp)
			}
		}
		return nil
	})
	if out == nil {
		writeError(w, 404, "not_found", "Escrow not found or you are not a participant.")
		return
	}
	if msgs == nil {
		msgs = []*Message{}
	}
	writeJSON(w, 200, map[string]any{"escrow": out, "messages": msgs})
}

// mutateEscrow is a small helper for state transitions.
func (a *App) mutateEscrow(id, actorID string, fn func(st *State, e *Escrow, actor *User) error) (*EscrowView, error) {
	var out *EscrowView
	err := a.db.Mutate(func(st *State) error {
		e := st.Escrows[id]
		if e == nil {
			return errNotFound
		}
		actor := st.Users[actorID]
		if actor == nil {
			return errNotFound
		}
		if err := fn(st, e, actor); err != nil {
			return err
		}
		v := a.viewOf(st, e, actorID)
		out = &v
		return nil
	})
	return out, err
}

func (a *App) getEscrowFor(r *http.Request, id string) (*Escrow, *User) {
	u := userFrom(r.Context())
	var e *Escrow
	_ = a.db.Read(func(st *State) error {
		if cur := st.Escrows[id]; cur != nil {
			e = cloneEscrow(cur)
		}
		return nil
	})
	return e, u
}

func (a *App) handleFundEscrow(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	e, u := a.getEscrowFor(r, id)
	if e == nil {
		writeError(w, 404, "not_found", "Escrow not found.")
		return
	}
	if e.BuyerID != u.ID {
		writeError(w, 403, "forbidden", "Only the buyer can fund this escrow.")
		return
	}
	if e.Status != "awaiting_funds" {
		writeError(w, 409, "invalid_state", "This escrow is not awaiting funds.")
		return
	}
	hold, err := a.ledger.Hold("hold:"+e.ID, e.ID, u.ID, e.Currency, e.Amount)
	if err != nil {
		var se *ServiceError
		if errors.As(err, &se) && se.Code == "insufficient_funds" {
			writeError(w, 402, "insufficient_funds", "Your "+e.Currency+" balance is too low. Top up your wallet first.")
			return
		}
		writeError(w, 502, "ledger_error", err.Error())
		return
	}
	out, err := a.mutateEscrow(id, u.ID, func(st *State, e *Escrow, actor *User) error {
		if e.Status != "awaiting_funds" {
			return nil // idempotent: already funded
		}
		e.HoldID = hold.HoldID
		e.Status = "funded"
		ts := now()
		e.FundedAt = &ts
		addTimeline(e, "funded", actor.ID, actor.Name,
			"Funds secured in escrow: "+e.Amount+" "+e.Currency+".", nil)
		a.notify(st, e.SellerID, "escrow", "Escrow funded",
			e.Amount+" "+e.Currency+" is now held for "+e.Reference+". You can deliver.", e.ID)
		a.hub.Publish(e.SellerID, Event{Type: "escrow.updated", Data: map[string]string{"escrowId": e.ID}, At: now()})
		return nil
	})
	if err != nil {
		writeError(w, 500, "internal", "Funds were secured but the escrow could not be updated. Contact support.")
		return
	}
	writeJSON(w, 200, out)
}

func (a *App) handleDeliverEscrow(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	out, err := a.mutateEscrow(id, userFrom(r.Context()).ID, func(st *State, e *Escrow, actor *User) error {
		if e.SellerID != actor.ID {
			return errors.New("Only the seller can mark this escrow delivered.")
		}
		if e.Status != "funded" {
			return errors.New("This escrow is not in a deliverable state.")
		}
		e.Status = "delivered"
		ts := now()
		e.DeliveredAt = &ts
		addTimeline(e, "delivered", actor.ID, actor.Name, "Seller marked the work as delivered.", nil)
		a.notify(st, e.BuyerID, "escrow", "Delivery submitted",
			"Review the delivery for "+e.Reference+" and release funds when satisfied.", e.ID)
		a.hub.Publish(e.BuyerID, Event{Type: "escrow.updated", Data: map[string]string{"escrowId": e.ID}, At: now()})
		return nil
	})
	if err != nil {
		writeError(w, 409, "invalid_state", err.Error())
		return
	}
	writeJSON(w, 200, out)
}

func (a *App) handleReleaseEscrow(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	e, u := a.getEscrowFor(r, id)
	if e == nil {
		writeError(w, 404, "not_found", "Escrow not found.")
		return
	}
	if e.BuyerID != u.ID {
		writeError(w, 403, "forbidden", "Only the buyer can release funds.")
		return
	}
	if e.Status != "delivered" && e.Status != "funded" {
		writeError(w, 409, "invalid_state", "This escrow cannot be released right now.")
		return
	}
	if e.SellerID == "" {
		writeError(w, 409, "seller_not_joined", "The seller has not joined XCROW yet.")
		return
	}
	if e.HoldID == "" {
		writeError(w, 409, "not_funded", "This escrow has no secured funds.")
		return
	}
	feeBps := 120
	if e.FeeQuote != nil {
		feeBps = e.FeeQuote.FeeBps
	}
	res, err := a.ledger.Release("release:"+e.ID, e.HoldID, e.SellerID, feeBps)
	if err != nil {
		writeError(w, 502, "ledger_error", err.Error())
		return
	}
	out, err := a.mutateEscrow(id, u.ID, func(st *State, e *Escrow, actor *User) error {
		if e.Status == "released" || e.Status == "refunded" {
			return nil
		}
		e.Status = "released"
		e.PlatformFee = res.Fee
		e.NetToSeller = res.Net
		ts := now()
		e.ReleasedAt = &ts
		addTimeline(e, "released", actor.ID, actor.Name,
			"Buyer released funds. Seller receives "+res.Net+" "+e.Currency+" (fee "+res.Fee+" "+e.Currency+").",
			map[string]any{"fee": res.Fee, "net": res.Net})
		a.notify(st, e.SellerID, "payment", "Escrow released",
			res.Net+" "+e.Currency+" was released to your wallet for "+e.Reference+".", e.ID)
		a.notify(st, e.BuyerID, "escrow", "Escrow complete",
			"You released funds for "+e.Reference+". This escrow is complete.", e.ID)
		a.hub.Publish(e.SellerID, Event{Type: "escrow.updated", Data: map[string]string{"escrowId": e.ID}, At: now()})
		a.hub.Publish(e.BuyerID, Event{Type: "escrow.updated", Data: map[string]string{"escrowId": e.ID}, At: now()})
		return nil
	})
	if err != nil {
		writeError(w, 500, "internal", "Funds moved but the escrow could not be updated. Contact support.")
		return
	}
	writeJSON(w, 200, out)
}

func (a *App) handleDisputeEscrow(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	var req struct {
		Reason string `json:"reason"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	reason := strings.TrimSpace(req.Reason)
	if len(reason) < 10 {
		writeError(w, 422, "invalid_reason", "Please describe the issue in at least 10 characters.")
		return
	}
	if len(reason) > 2000 {
		writeError(w, 422, "invalid_reason", "Keep the reason under 2000 characters.")
		return
	}
	out, err := a.mutateEscrow(id, userFrom(r.Context()).ID, func(st *State, e *Escrow, actor *User) error {
		if actor.ID != e.BuyerID && actor.ID != e.SellerID {
			return errors.New("Only escrow participants can open a dispute.")
		}
		if e.Status != "funded" && e.Status != "delivered" {
			return errors.New("Escrows can be disputed once funded.")
		}
		e.Status = "disputed"
		d := &Dispute{
			ID: newID("dsp"), EscrowID: e.ID, OpenedBy: actor.ID, Reason: reason,
			Status: "open", CreatedAt: now(),
		}
		e.Dispute = d
		addTimeline(e, "disputed", actor.ID, actor.Name, "Dispute opened. An XCROW arbitrator will review.", nil)
		other := e.BuyerID
		if actor.ID == e.BuyerID {
			other = e.SellerID
		}
		a.notify(st, other, "dispute", "Dispute opened",
			actor.Name+" opened a dispute on "+e.Reference+".", e.ID)
		for _, admin := range st.Users {
			if admin.Role == "admin" {
				a.notify(st, admin.ID, "admin", "Dispute needs review",
					e.Reference+" is disputed: "+reason, e.ID)
			}
		}
		a.hub.Publish(e.BuyerID, Event{Type: "escrow.updated", Data: map[string]string{"escrowId": e.ID}, At: now()})
		a.hub.Publish(e.SellerID, Event{Type: "escrow.updated", Data: map[string]string{"escrowId": e.ID}, At: now()})
		return nil
	})
	if err != nil {
		writeError(w, 409, "invalid_state", err.Error())
		return
	}
	writeJSON(w, 200, out)
}

func (a *App) handleCancelEscrow(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	out, err := a.mutateEscrow(id, userFrom(r.Context()).ID, func(st *State, e *Escrow, actor *User) error {
		if e.BuyerID != actor.ID {
			return errors.New("Only the buyer can cancel this escrow.")
		}
		if e.Status != "awaiting_funds" {
			return errors.New("Only unfunded escrows can be cancelled.")
		}
		e.Status = "cancelled"
		addTimeline(e, "cancelled", actor.ID, actor.Name, "Escrow cancelled before funding.", nil)
		a.notify(st, e.SellerID, "escrow", "Escrow cancelled", e.Reference+" was cancelled by the buyer.", e.ID)
		return nil
	})
	if err != nil {
		writeError(w, 409, "invalid_state", err.Error())
		return
	}
	writeJSON(w, 200, out)
}

// resolveEscrow is shared by the Rails admin proxy path and the internal API.
func (a *App) resolveEscrow(escrowID, resolution, note, adminEmail string) (*EscrowView, error) {
	var e *Escrow
	_ = a.db.Read(func(st *State) error {
		if cur := st.Escrows[escrowID]; cur != nil {
			e = cloneEscrow(cur)
		}
		return nil
	})
	if e == nil {
		return nil, errNotFound
	}
	if e.Status != "disputed" {
		return nil, errors.New("this escrow is not disputed")
	}
	if resolution != "release" && resolution != "refund" {
		return nil, errors.New("resolution must be release or refund")
	}
	if e.HoldID == "" {
		return nil, errors.New("escrow has no funds held")
	}
	if resolution == "release" && e.SellerID == "" {
		return nil, errors.New("seller has not joined yet")
	}

	var fee, net string
	if resolution == "release" {
		feeBps := 120
		if e.FeeQuote != nil {
			feeBps = e.FeeQuote.FeeBps
		}
		res, err := a.ledger.Release("admin-release:"+e.ID, e.HoldID, e.SellerID, feeBps)
		if err != nil {
			return nil, err
		}
		fee, net = res.Fee, res.Net
	} else {
		if _, err := a.ledger.Refund("admin-refund:"+e.ID, e.HoldID); err != nil {
			return nil, err
		}
	}

	var adminID string
	var out *EscrowView
	err := a.db.Mutate(func(st *State) error {
		e := st.Escrows[escrowID]
		if e == nil || e.Dispute == nil {
			return errNotFound
		}
		for _, admin := range st.Users {
			if admin.Role == "admin" && (adminEmail == "" || admin.Email == adminEmail) {
				adminID = admin.ID
				break
			}
		}
		ts := now()
		e.Dispute.Status = "resolved"
		e.Dispute.Resolution = resolution
		e.Dispute.AdminNote = note
		e.Dispute.ResolvedBy = adminEmail
		e.Dispute.ResolvedAt = &ts
		if resolution == "release" {
			e.Status = "released"
			e.PlatformFee = fee
			e.NetToSeller = net
			e.ReleasedAt = &ts
			addTimeline(e, "resolved", adminID, "XCROW Arbitration",
				"Arbitrator released funds to the seller. "+net+" "+e.Currency+" paid out (fee "+fee+").", nil)
		} else {
			e.Status = "refunded"
			e.ReleasedAt = &ts
			addTimeline(e, "resolved", adminID, "XCROW Arbitration",
				"Arbitrator refunded the buyer "+e.Amount+" "+e.Currency+".", nil)
		}
		if note != "" {
			addTimeline(e, "admin_note", adminID, "XCROW Arbitration", note, nil)
		}
		a.notify(st, e.BuyerID, "dispute", "Dispute resolved",
			"Arbitration on "+e.Reference+" resolved: "+resolution+".", e.ID)
		a.notify(st, e.SellerID, "dispute", "Dispute resolved",
			"Arbitration on "+e.Reference+" resolved: "+resolution+".", e.ID)
		a.hub.Publish(e.BuyerID, Event{Type: "escrow.updated", Data: map[string]string{"escrowId": e.ID}, At: now()})
		a.hub.Publish(e.SellerID, Event{Type: "escrow.updated", Data: map[string]string{"escrowId": e.ID}, At: now()})
		v := a.viewOf(st, e, adminID)
		out = &v
		return nil
	})
	return out, err
}

func (a *App) handleInternalResolve(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Resolution string `json:"resolution"`
		Note       string `json:"note"`
		AdminEmail string `json:"adminEmail"`
	}
	if err := decodeJSON(r, &req); err != nil {
		writeError(w, 400, "bad_request", err.Error())
		return
	}
	out, err := a.resolveEscrow(r.PathValue("id"), req.Resolution, req.Note, req.AdminEmail)
	if err != nil {
		writeError(w, 422, "resolve_failed", err.Error())
		return
	}
	writeJSON(w, 200, out)
}

func (a *App) handleInternalEscrows(w http.ResponseWriter, r *http.Request) {
	status := r.URL.Query().Get("status")
	var views []EscrowView
	_ = a.db.Read(func(st *State) error {
		for _, e := range st.Escrows {
			if status != "" && e.Status != status {
				continue
			}
			views = append(views, a.viewOf(st, e, ""))
		}
		return nil
	})
	sort.Slice(views, func(i, j int) bool { return views[i].UpdatedAt.After(views[j].UpdatedAt) })
	if views == nil {
		views = []EscrowView{}
	}
	// Include all users so the admin console can resolve identities.
	var users []PublicUser
	_ = a.db.Read(func(st *State) error {
		for _, u := range st.Users {
			users = append(users, u.Public())
		}
		return nil
	})
	writeJSON(w, 200, map[string]any{"escrows": views, "users": users})
}

func (a *App) handleInternalStats(w http.ResponseWriter, r *http.Request) {
	var userCount, msgCount, openDisputes int
	byStatus := map[string]int{}
	volumes := map[string]*big.Rat{}
	_ = a.db.Read(func(st *State) error {
		userCount = len(st.Users)
		msgCount = len(st.Messages)
		for _, e := range st.Escrows {
			byStatus[e.Status]++
			if e.Status == "cancelled" {
				continue
			}
			if volumes[e.Currency] == nil {
				volumes[e.Currency] = new(big.Rat)
			}
			if amt, ok := new(big.Rat).SetString(e.Amount); ok {
				volumes[e.Currency].Add(volumes[e.Currency], amt)
			}
			if e.Dispute != nil && e.Dispute.Status == "open" {
				openDisputes++
			}
		}
		return nil
	})
	volumeOut := map[string]string{}
	for code, rat := range volumes {
		decimals := 2
		if c, ok := a.currencies[code]; ok {
			decimals = c.Decimals
		}
		volumeOut[code] = rat.FloatString(decimals)
	}
	writeJSON(w, 200, map[string]any{
		"users": userCount, "messages": msgCount,
		"escrowsByStatus": byStatus, "volumeByCurrency": volumeOut,
		"openDisputes": openDisputes,
		"generatedAt":  now(),
	})
}

func (a *App) handleInternalUsers(w http.ResponseWriter, r *http.Request) {
	q := strings.ToLower(r.URL.Query().Get("q"))
	var users []PublicUser
	_ = a.db.Read(func(st *State) error {
		for _, u := range st.Users {
			if q == "" || strings.Contains(strings.ToLower(u.Email+" "+u.Name), q) {
				users = append(users, u.Public())
			}
		}
		return nil
	})
	writeJSON(w, 200, map[string]any{"users": users})
}

var _ = log.Printf
