package atlas

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAdminGuardAndShell(t *testing.T) {
	f := newManagementFixture(t)
	for _, path := range []string{"/api/admin/overview", "/api/admin/listings", "/api/admin/accounts"} {
		for _, actor := range []string{"", "publisher", "administrator"} {
			w := f.request("GET", path, actor, nil, "", "")
			want := 200
			if actor == "" {
				want = 401
			} else if actor != "administrator" {
				want = 403
			}
			if w.Code != want {
				t.Fatalf("%s actor=%q status=%d want=%d: %s", path, actor, w.Code, want, w.Body)
			}
			if w.Header().Get("Cache-Control") != "no-store" {
				t.Fatal("admin API must not cache")
			}
		}
	}
	if err := os.WriteFile(filepath.Join(f.server.StaticDir, "index.html"), []byte("<html>admin shell</html>"), 0600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{"/adminer", "/adminer/"} {
		w := f.request("GET", path, "", nil, "", "")
		if w.Code != 200 || !strings.Contains(w.Body.String(), "admin shell") || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("shell %s: %d %s cache=%s", path, w.Code, w.Body, w.Header().Get("Cache-Control"))
		}
	}
	for _, path := range []string{"/adminer/secret", "/adminer/.env"} {
		if w := f.request("GET", path, "", nil, "", ""); w.Code != 404 {
			t.Fatalf("unexpected static path %s: %d", path, w.Code)
		}
	}
	f.server.Auth = nil
	w := httptest.NewRecorder()
	f.server.Handler().ServeHTTP(w, httptest.NewRequest("GET", "/api/admin/overview", nil))
	if w.Code != 401 {
		t.Fatalf("nil auth: %d", w.Code)
	}
}

func TestAdminOverviewAndPagination(t *testing.T) {
	f := newManagementFixture(t)
	f.server.Maps.regions["330106"] = Region{Code: "330106", Name: "西湖区", Level: "district"}
	for i := 0; i < 24; i++ {
		l := f.listing
		l.ID = fmt.Sprintf("admin-home-%02d", i)
		l.Title = fmt.Sprintf("Search 100%% home %02d", i)
		l.Type = "合租"
		l.Address = "address-search-only"
		l.CreatedAt = time.Now().UTC().Format(time.RFC3339)
		if err := f.server.Store.Insert(context.Background(), l); err != nil {
			t.Fatal(err)
		}
	}
	var overview struct {
		Listings, Accounts, ActiveSessions, RecentListings, Regions int
		Types                                                       map[string]int
		System                                                      struct {
			Database                  string
			Publishing, MailAvailable bool
			AdminCount                int
		}
	}
	w := f.request("GET", "/api/admin/overview", "administrator", nil, "", "")
	if err := json.Unmarshal(w.Body.Bytes(), &overview); err != nil {
		t.Fatal(err)
	}
	if overview.Listings != 25 || overview.Accounts != 3 || overview.ActiveSessions != 3 || overview.RecentListings < 24 || overview.Regions != len(f.server.Maps.List("")) || overview.Types["合租"] != 24 || overview.System.Database != "SQLite" || overview.System.AdminCount != 1 {
		t.Fatalf("overview: %+v body=%s", overview, w.Body)
	}
	var listings struct {
		Items []struct {
			Listing    Listing `json:"listing"`
			OwnerEmail string  `json:"ownerEmail"`
		}
		Total, Page, PageSize int
	}
	w = f.request("GET", "/api/admin/listings?q=100%25&type=合租&page=2", "administrator", nil, "", "")
	if w.Code != 200 {
		t.Fatalf("listings %d %s", w.Code, w.Body)
	}
	if err := json.Unmarshal(w.Body.Bytes(), &listings); err != nil {
		t.Fatal(err)
	}
	if listings.Total != 24 || len(listings.Items) != 4 || listings.PageSize != 20 || listings.Page != 2 || listings.Items[0].OwnerEmail != "900000001@qq.com" || !listings.Items[0].Listing.CanManage {
		t.Fatalf("listings %+v", listings)
	}
	w = f.request("GET", "/api/admin/listings?q=900000001", "administrator", nil, "", "")
	if w.Code != 200 {
		t.Fatal(w.Body)
	}
	w = f.request("GET", "/api/admin/listings?q=address-search-only", "administrator", nil, "", "")
	if err := json.Unmarshal(w.Body.Bytes(), &listings); err != nil {
		t.Fatal(err)
	}
	if w.Code != 200 || listings.Total != 24 {
		t.Fatalf("address search %d %+v", w.Code, listings)
	}
	for i := 0; i < 23; i++ {
		_, err := f.server.Store.DB.Exec("INSERT INTO accounts(id,email,password_hash,created_at,verified_at) VALUES(?,?,?,1,1)", fmt.Sprintf("extra-%02d", i), fmt.Sprintf("extra%02d@qq.com", i), "private-hash")
		if err != nil {
			t.Fatal(err)
		}
	}
	var accounts struct {
		Items []struct {
			ID, Email, Role              string
			CreatedAt, VerifiedAt        int64
			ListingCount, ActiveSessions int
		}
		Total, Page, PageSize int
	}
	w = f.request("GET", "/api/admin/accounts?page=2", "administrator", nil, "", "")
	if err := json.Unmarshal(w.Body.Bytes(), &accounts); err != nil {
		t.Fatal(err)
	}
	if w.Code != 200 || accounts.Total != 26 || len(accounts.Items) != 6 || accounts.PageSize != 20 {
		t.Fatalf("accounts %d %+v", w.Code, accounts)
	}
	w = f.request("GET", "/api/admin/accounts?q=900000001", "administrator", nil, "", "")
	if err := json.Unmarshal(w.Body.Bytes(), &accounts); err != nil {
		t.Fatal(err)
	}
	if accounts.Total != 1 || accounts.Items[0].ListingCount != 25 || accounts.Items[0].ActiveSessions != 1 || accounts.Items[0].Role != "user" {
		t.Fatalf("filtered accounts %+v", accounts)
	}
	if strings.Contains(w.Body.String(), "password") || strings.Contains(w.Body.String(), "token_hash") {
		t.Fatal("secret account fields leaked")
	}
	for _, path := range []string{"/api/admin/listings?page=0", "/api/admin/accounts?page=abc", "/api/admin/accounts?page=100001", "/api/admin/listings?type=invalid", "/api/admin/accounts?q=" + strings.Repeat("a", 101)} {
		if w := f.request("GET", path, "administrator", nil, "", ""); w.Code != 400 {
			t.Fatalf("invalid query %s: %d %s", path, w.Code, w.Body)
		}
	}
}

func TestCoverageCountsListingsAndDistricts(t *testing.T) {
	f := newManagementFixture(t)
	var coverage struct{ Listings, Districts int }
	w := f.request("GET", "/api/coverage", "", nil, "", "")
	if w.Code != 200 {
		t.Fatalf("coverage anonymous %d %s", w.Code, w.Body)
	}
	if err := json.Unmarshal(w.Body.Bytes(), &coverage); err != nil {
		t.Fatal(err)
	}
	if coverage.Listings != 1 || coverage.Districts != 1 {
		t.Fatalf("coverage %+v", coverage)
	}
	if strings.Contains(w.Body.String(), "title") || strings.Contains(w.Body.String(), "contact") {
		t.Fatal("coverage must not leak listing fields")
	}
	second := f.listing
	second.ID, second.DistrictCode, second.Contact, second.Title = "coverage-second", "330110", "second-contact", "余杭区另一套房源"
	if err := f.server.Store.Insert(context.Background(), second); err != nil {
		t.Fatal(err)
	}
	w = f.request("GET", "/api/coverage", "", nil, "", "")
	if err := json.Unmarshal(w.Body.Bytes(), &coverage); err != nil {
		t.Fatal(err)
	}
	if coverage.Listings != 2 || coverage.Districts != 2 {
		t.Fatalf("coverage after insert %+v", coverage)
	}
	for _, path := range []string{"/api/coverage?region=330000", "/api/coverage?ids=managed-home"} {
		if w := f.request("GET", path, "", nil, "", ""); w.Code != 200 {
			t.Fatalf("unsupported query must be ignored %s: %d", path, w.Code)
		}
	}
}

func TestAdminRevokeSessions(t *testing.T) {
	f := newManagementFixture(t)
	path := "/api/admin/accounts/publisher/revoke-sessions"
	for _, test := range []struct {
		actor, origin string
		status        int
	}{{"", "http://example.com", 401}, {"publisher", "http://example.com", 403}, {"administrator", "http://evil.example", 403}} {
		w := f.request("POST", path, test.actor, nil, "", test.origin)
		if w.Code != test.status {
			t.Fatalf("revoke %+v: %d %s", test, w.Code, w.Body)
		}
	}
	w := f.request("POST", "/api/admin/accounts/administrator/revoke-sessions", "administrator", nil, "", "http://example.com")
	if w.Code != 403 {
		t.Fatalf("admin target %d %s", w.Code, w.Body)
	}
	w = f.request("POST", "/api/admin/accounts/missing/revoke-sessions", "administrator", nil, "", "http://example.com")
	if w.Code != 404 {
		t.Fatalf("missing target %d %s", w.Code, w.Body)
	}
	w = f.request("POST", path, "administrator", nil, "", "http://example.com")
	if w.Code != 200 {
		t.Fatalf("revoke %d %s", w.Code, w.Body)
	}
	var sessions, accounts, listings int
	f.server.Store.DB.QueryRow("SELECT COUNT(*) FROM account_sessions WHERE account_id='publisher'").Scan(&sessions)
	f.server.Store.DB.QueryRow("SELECT COUNT(*) FROM accounts").Scan(&accounts)
	f.server.Store.DB.QueryRow("SELECT COUNT(*) FROM listings").Scan(&listings)
	if sessions != 0 || accounts != 3 || listings != 1 {
		t.Fatalf("unexpected mutation sessions=%d accounts=%d listings=%d", sessions, accounts, listings)
	}
	if w := f.request("GET", "/api/admin/overview", "administrator", nil, "", ""); w.Code != 200 {
		t.Fatal("administrator session was revoked")
	}
}

func TestAdminRevokeRateLimit(t *testing.T) {
	f := newManagementFixture(t)
	for i := 0; i < 31; i++ {
		w := f.request("POST", "/api/admin/accounts/publisher/revoke-sessions", "administrator", nil, "", "http://example.com")
		if i == 30 && w.Code != 429 {
			t.Fatalf("expected rate limit, got %d: %s", w.Code, w.Body)
		}
	}
}
