package atlas

import (
	"database/sql"
	"errors"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

func (s *Server) adminRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/admin/overview", s.adminOverview)
	mux.HandleFunc("GET /api/admin/listings", s.adminListings)
	mux.HandleFunc("GET /api/admin/accounts", s.adminAccounts)
	mux.HandleFunc("POST /api/admin/accounts/{id}/revoke-sessions", s.adminRevokeSessions)
	mux.HandleFunc("GET /adminer", s.adminPage)
	mux.HandleFunc("GET /adminer/{$}", s.adminPage)
}

// The shell is public; every data endpoint independently authenticates its caller.
func (s *Server) adminPage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	root, err := os.OpenRoot(s.StaticDir)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer root.Close()
	file, err := root.Open("index.html")
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	http.ServeContent(w, r, "index.html", info.ModTime(), file)
}

func (s *Server) requireAdmin(w http.ResponseWriter, r *http.Request) *Account {
	if s.Auth == nil {
		fail(w, 401, "请先登录")
		return nil
	}
	user, err := s.Auth.Current(r)
	if err != nil {
		fail(w, 503, "账号服务暂不可用")
		return nil
	}
	if user == nil {
		fail(w, 401, "请先登录")
		return nil
	}
	if user.Role != "admin" {
		fail(w, 403, "需要管理员权限")
		return nil
	}
	return user
}

func adminQuery(w http.ResponseWriter, r *http.Request) (string, int, bool) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if utf8.RuneCountInString(q) > 100 {
		fail(w, 400, "关键词过长")
		return "", 0, false
	}
	page := 1
	if raw := r.URL.Query().Get("page"); raw != "" {
		var err error
		page, err = strconv.Atoi(raw)
		if err != nil || page < 1 || page > 100000 {
			fail(w, 400, "页码无效")
			return "", 0, false
		}
	}
	return q, page, true
}

func (s *Server) adminOverview(w http.ResponseWriter, r *http.Request) {
	if s.requireAdmin(w, r) == nil {
		return
	}
	now := s.Auth.now()
	counts := map[string]int{"regions": len(s.Maps.List(""))}
	queries := []struct {
		key, sql string
		args     []any
	}{
		{"listings", "SELECT COUNT(*) FROM listings", nil},
		{"accounts", "SELECT COUNT(*) FROM accounts", nil},
		{"activeSessions", "SELECT COUNT(*) FROM account_sessions WHERE expires_at>?", []any{now.Unix()}},
		{"recentListings", "SELECT COUNT(*) FROM listings WHERE created_at>=?", []any{now.Add(-7 * 24 * time.Hour).UTC().Format(time.RFC3339)}},
	}
	for _, q := range queries {
		var n int
		if err := s.Store.DB.QueryRowContext(r.Context(), s.Store.bind(q.sql), q.args...).Scan(&n); err != nil {
			fail(w, 503, "统计加载失败")
			return
		}
		counts[q.key] = n
	}
	types := map[string]int{"整租": 0, "合租": 0, "转租": 0}
	rows, err := s.Store.DB.QueryContext(r.Context(), "SELECT type,COUNT(*) FROM listings GROUP BY type")
	if err != nil {
		fail(w, 503, "统计加载失败")
		return
	}
	for rows.Next() {
		var kind string
		var n int
		if err = rows.Scan(&kind, &n); err != nil {
			break
		}
		types[kind] = n
	}
	rowErr := rows.Err()
	rows.Close()
	if err != nil || rowErr != nil {
		fail(w, 503, "统计加载失败")
		return
	}
	type cityCount struct {
		Name  string `json:"name"`
		Count int    `json:"count"`
	}
	cities := []cityCount{}
	rows, err = s.Store.DB.QueryContext(r.Context(), "SELECT city,COUNT(*) AS total FROM listings GROUP BY city ORDER BY total DESC,city ASC LIMIT 20")
	if err != nil {
		fail(w, 503, "统计加载失败")
		return
	}
	for rows.Next() {
		var city cityCount
		if err = rows.Scan(&city.Name, &city.Count); err != nil {
			break
		}
		cities = append(cities, city)
	}
	rowErr = rows.Err()
	rows.Close()
	if err != nil || rowErr != nil {
		fail(w, 503, "统计加载失败")
		return
	}
	adminCount := 0
	// Count only the configured whitelist, rather than materializing every account.
	if len(s.Auth.adminEmails) > 0 {
		binds, emails := []string{}, []any{}
		for email := range s.Auth.adminEmails {
			binds = append(binds, "?")
			emails = append(emails, email)
		}
		query := "SELECT COUNT(*) FROM accounts WHERE email IN (" + strings.Join(binds, ",") + ")"
		if err = s.Store.DB.QueryRowContext(r.Context(), s.Store.bind(query), emails...).Scan(&adminCount); err != nil {
			fail(w, 503, "统计加载失败")
			return
		}
	}
	database := "SQLite"
	if s.Store.Postgres {
		database = "PostgreSQL"
	}
	send(w, 200, map[string]any{"listings": counts["listings"], "accounts": counts["accounts"], "activeSessions": counts["activeSessions"], "recentListings": counts["recentListings"], "regions": counts["regions"], "types": types, "cities": cities, "system": map[string]any{"database": database, "publishing": s.AllowPublish, "mailAvailable": s.Auth.Mailer != nil, "adminCount": adminCount}})
}

func (s *Server) adminListings(w http.ResponseWriter, r *http.Request) {
	if s.requireAdmin(w, r) == nil {
		return
	}
	q, page, ok := adminQuery(w, r)
	if !ok {
		return
	}
	conditions := []string{"1=1"}
	args := []any{}
	if q != "" {
		conditions = append(conditions, `LOWER(l.title||' '||l.city||' '||l.district||' '||l.community||' '||l.address||' '||COALESCE(a.email,'')) LIKE ? ESCAPE '\'`)
		args = append(args, escapeLike(q))
	}
	if kind := r.URL.Query().Get("type"); kind != "" {
		if kind != "整租" && kind != "合租" && kind != "转租" {
			fail(w, 400, "租赁类型无效")
			return
		}
		conditions = append(conditions, "l.type=?")
		args = append(args, kind)
	}
	where := " WHERE " + strings.Join(conditions, " AND ")
	join := " FROM listings l LEFT JOIN accounts a ON a.id=l.owner"
	var total int
	if err := s.Store.DB.QueryRowContext(r.Context(), s.Store.bind("SELECT COUNT(*)"+join+where), args...).Scan(&total); err != nil {
		fail(w, 503, "房源加载失败")
		return
	}
	// Read IDs and owner emails first: SQLite uses one connection, so close rows
	// before loading full details to avoid a nested-query pool deadlock.
	rows, err := s.Store.DB.QueryContext(r.Context(), s.Store.bind("SELECT l.id,COALESCE(a.email,'')"+join+where+" ORDER BY l.created_at DESC,l.id ASC LIMIT ? OFFSET ?"), append(append([]any{}, args...), 20, (page-1)*20)...)
	if err != nil {
		fail(w, 503, "房源加载失败")
		return
	}
	type ref struct{ id, email string }
	refs := []ref{}
	for rows.Next() {
		var x ref
		if err = rows.Scan(&x.id, &x.email); err != nil {
			break
		}
		refs = append(refs, x)
	}
	rowErr := rows.Err()
	rows.Close()
	if err != nil || rowErr != nil {
		fail(w, 503, "房源加载失败")
		return
	}
	type item struct {
		Listing    Listing `json:"listing"`
		OwnerEmail string  `json:"ownerEmail"`
	}
	items := []item{}
	if len(refs) > 0 {
		binds, ids := []string{}, []any{}
		emails := map[string]string{}
		for _, x := range refs {
			binds = append(binds, "?")
			ids = append(ids, x.id)
			emails[x.id] = x.email
		}
		listings, err := s.Store.readListings(r.Context(), " WHERE l.id IN ("+strings.Join(binds, ",")+") ORDER BY l.created_at DESC,l.id ASC", ids...)
		if err != nil {
			fail(w, 503, "房源加载失败")
			return
		}
		for _, listing := range listings {
			listing.CanManage = true
			items = append(items, item{listing, emails[listing.ID]})
		}
	}
	send(w, 200, map[string]any{"items": items, "total": total, "page": page, "pageSize": 20})
}

func (s *Server) adminAccounts(w http.ResponseWriter, r *http.Request) {
	if s.requireAdmin(w, r) == nil {
		return
	}
	q, page, ok := adminQuery(w, r)
	if !ok {
		return
	}
	where := ""
	args := []any{}
	if q != "" {
		where = ` WHERE LOWER(a.email) LIKE ? ESCAPE '\'`
		args = append(args, escapeLike(q))
	}
	var total int
	if err := s.Store.DB.QueryRowContext(r.Context(), s.Store.bind("SELECT COUNT(*) FROM accounts a"+where), args...).Scan(&total); err != nil {
		fail(w, 503, "账号加载失败")
		return
	}
	query := `SELECT a.id,a.email,a.created_at,a.verified_at,(SELECT COUNT(*) FROM listings l WHERE l.owner=a.id),(SELECT COUNT(*) FROM account_sessions s WHERE s.account_id=a.id AND s.expires_at>?) FROM accounts a` + where + ` ORDER BY a.created_at DESC,a.id ASC LIMIT ? OFFSET ?`
	values := append([]any{s.Auth.now().Unix()}, args...)
	values = append(values, 20, (page-1)*20)
	rows, err := s.Store.DB.QueryContext(r.Context(), s.Store.bind(query), values...)
	if err != nil {
		fail(w, 503, "账号加载失败")
		return
	}
	type account struct {
		ID             string `json:"id"`
		Email          string `json:"email"`
		Role           string `json:"role"`
		CreatedAt      int64  `json:"createdAt"`
		VerifiedAt     int64  `json:"verifiedAt"`
		ListingCount   int    `json:"listingCount"`
		ActiveSessions int    `json:"activeSessions"`
	}
	items := []account{}
	for rows.Next() {
		var a account
		if err = rows.Scan(&a.ID, &a.Email, &a.CreatedAt, &a.VerifiedAt, &a.ListingCount, &a.ActiveSessions); err != nil {
			break
		}
		a.Role = s.Auth.role(a.Email)
		items = append(items, a)
	}
	rowErr := rows.Err()
	rows.Close()
	if err != nil || rowErr != nil {
		fail(w, 503, "账号加载失败")
		return
	}
	send(w, 200, map[string]any{"items": items, "total": total, "page": page, "pageSize": 20})
}

func (s *Server) adminRevokeSessions(w http.ResponseWriter, r *http.Request) {
	user := s.requireAdmin(w, r)
	if user == nil {
		return
	}
	if !sameOrigin(w, r) {
		return
	}
	if !s.Auth.rate(w, r, "admin-revoke:"+user.ID, 30, 3600) {
		return
	}
	id := r.PathValue("id")
	if id == "" || len(id) > 64 {
		fail(w, 400, "账号无效")
		return
	}
	var email string
	err := s.Store.DB.QueryRowContext(r.Context(), s.Store.bind("SELECT email FROM accounts WHERE id=?"), id).Scan(&email)
	if errors.Is(err, sql.ErrNoRows) {
		fail(w, 404, "账号不存在")
		return
	}
	if err != nil {
		fail(w, 503, "账号加载失败")
		return
	}
	if s.Auth.role(email) == "admin" {
		fail(w, 403, "不能撤销管理员的会话")
		return
	}
	if _, err = s.Store.DB.ExecContext(r.Context(), s.Store.bind("DELETE FROM account_sessions WHERE account_id=?"), id); err != nil {
		fail(w, 503, "会话撤销失败")
		return
	}
	send(w, 200, map[string]bool{"ok": true})
}
