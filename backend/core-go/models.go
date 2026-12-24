package main

import "time"

// User is the account record kept by the core service.
type User struct {
	ID               string     `json:"id"`
	Email            string     `json:"email"`
	Name             string     `json:"name"`
	PasswordHash     string     `json:"passwordHash"`
	Role             string     `json:"role"`
	AvatarColor      string     `json:"avatarColor"`
	EmailVerified    bool       `json:"emailVerified"`
	VerificationCode string     `json:"verificationCode,omitempty"`
	TwoFAEnabled     bool       `json:"twoFAEnabled"`
	KYCStatus        string     `json:"kycStatus"`
	KYCSubmittedAt   *time.Time `json:"kycSubmittedAt,omitempty"`
	TrustPoints      int        `json:"trustPoints"`
	CreatedAt        time.Time  `json:"createdAt"`
	LastLoginAt      *time.Time `json:"lastLoginAt,omitempty"`
}

// PublicUser is the safe projection returned to clients.
type PublicUser struct {
	ID            string    `json:"id"`
	Email         string    `json:"email"`
	Name          string    `json:"name"`
	Role          string    `json:"role"`
	AvatarColor   string    `json:"avatarColor"`
	EmailVerified bool      `json:"emailVerified"`
	TwoFAEnabled  bool      `json:"twoFAEnabled"`
	KYCStatus     string    `json:"kycStatus"`
	TrustPoints   int       `json:"trustPoints"`
	CreatedAt     time.Time `json:"createdAt"`
}

func (u *User) Public() PublicUser {
	return PublicUser{
		ID: u.ID, Email: u.Email, Name: u.Name, Role: u.Role,
		AvatarColor: u.AvatarColor, EmailVerified: u.EmailVerified,
		TwoFAEnabled: u.TwoFAEnabled, KYCStatus: u.KYCStatus,
		TrustPoints: u.TrustPoints, CreatedAt: u.CreatedAt,
	}
}

type TimelineEvent struct {
	ID        string         `json:"id"`
	Type      string         `json:"type"`
	ActorID   string         `json:"actorId,omitempty"`
	ActorName string         `json:"actorName,omitempty"`
	Message   string         `json:"message"`
	At        time.Time      `json:"at"`
	Meta      map[string]any `json:"meta,omitempty"`
}

type Dispute struct {
	ID         string     `json:"id"`
	EscrowID   string     `json:"escrowId"`
	OpenedBy   string     `json:"openedBy"`
	Reason     string     `json:"reason"`
	Status     string     `json:"status"` // open | resolved
	Resolution string     `json:"resolution,omitempty"` // release | refund
	AdminNote  string     `json:"adminNote,omitempty"`
	ResolvedBy string     `json:"resolvedBy,omitempty"`
	CreatedAt  time.Time  `json:"createdAt"`
	ResolvedAt *time.Time `json:"resolvedAt,omitempty"`
}

type FeeQuote struct {
	FeeBps    int       `json:"feeBps"`
	RiskScore int       `json:"riskScore"`
	RiskBand  string    `json:"riskBand"`
	Flags     []string  `json:"flags"`
	Engine    string    `json:"engine"`
	QuotedAt  time.Time `json:"quotedAt"`
}

type Escrow struct {
	ID            string          `json:"id"`
	Reference     string          `json:"reference"`
	CreatorID     string          `json:"creatorId"`
	BuyerID       string          `json:"buyerId"`
	SellerID      string          `json:"sellerId,omitempty"`
	SellerEmail   string          `json:"sellerEmail"`
	Title         string          `json:"title"`
	Description   string          `json:"description"`
	Amount        string          `json:"amount"`
	Currency      string          `json:"currency"`
	Status        string          `json:"status"`
	HoldID        string          `json:"holdId,omitempty"`
	FeeQuote      *FeeQuote       `json:"feeQuote,omitempty"`
	PlatformFee   string          `json:"platformFee,omitempty"`
	NetToSeller   string          `json:"netToSeller,omitempty"`
	DeadlineHours int             `json:"deadlineHours"`
	DeadlineAt    *time.Time      `json:"deadlineAt,omitempty"`
	Timeline      []TimelineEvent `json:"timeline"`
	Dispute       *Dispute        `json:"dispute,omitempty"`
	CreatedAt     time.Time       `json:"createdAt"`
	UpdatedAt     time.Time       `json:"updatedAt"`
	FundedAt      *time.Time      `json:"fundedAt,omitempty"`
	DeliveredAt   *time.Time      `json:"deliveredAt,omitempty"`
	ReleasedAt    *time.Time      `json:"releasedAt,omitempty"`
}

type Message struct {
	ID         string    `json:"id"`
	EscrowID   string    `json:"escrowId"`
	SenderID   string    `json:"senderId"`
	SenderName string    `json:"senderName"`
	Body       string    `json:"body"`
	CreatedAt  time.Time `json:"createdAt"`
}

type Notification struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	Type      string    `json:"type"`
	Title     string    `json:"title"`
	Body      string    `json:"body"`
	EscrowID  string    `json:"escrowId,omitempty"`
	Read      bool      `json:"read"`
	CreatedAt time.Time `json:"createdAt"`
}

type RefreshToken struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	TokenHash string    `json:"tokenHash"`
	ExpiresAt time.Time `json:"expiresAt"`
	CreatedAt time.Time `json:"createdAt"`
	Revoked   bool      `json:"revoked"`
}

type LoginChallenge struct {
	ID        string    `json:"id"`
	UserID    string    `json:"userId"`
	Code      string    `json:"code"`
	ExpiresAt time.Time `json:"expiresAt"`
	Attempts  int       `json:"attempts"`
}

// EscrowView enriches an escrow with participant profiles for the client.
type EscrowView struct {
	*Escrow
	Buyer  PublicUser  `json:"buyer"`
	Seller *PublicUser `json:"seller,omitempty"`
	Role   string      `json:"role"`
}
