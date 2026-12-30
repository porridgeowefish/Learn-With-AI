package httpapi

import (
	"errors"
	"io"
	"net/http"
	"strings"

	"github.com/xmz14/lll/backend-go/internal/cloud/auth"
	"github.com/xmz14/lll/backend-go/internal/cloud/store"
)

// EnableGitHub registers the OAuth endpoints during server assembly.
func (s *Server) EnableGitHub(g *auth.GitHub) {
	s.mux.HandleFunc("POST /v1/auth/github/start", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Challenge string
			Link      bool
		}
		if !decode(w, r, &in, 4096) || !s.allowAuth(w, r, "github-start", "", 20) {
			return
		}
		var owner, ownerToken string
		if in.Link {
			account, ok := s.authenticated(w, r)
			if !ok {
				return
			}
			owner = account.ID
			ownerToken = bearer(r)
		}
		result, err := g.Start(r.Context(), in.Challenge, owner, ownerToken)
		if err != nil {
			authError(w, err)
			return
		}
		respond(w, http.StatusOK, result)
	})
	s.mux.HandleFunc("GET /v1/auth/github/callback", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Type", "text/plain; charset=utf-8")
		q := r.URL.Query()
		if err := g.Callback(r.Context(), q.Get("state"), q.Get("code")); err != nil {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, authPageText(r, "GitHub authorization was not completed. Return to Learn-With-AI for details.", "GitHub 授权未完成。请回到 Learn-With-AI 查看详情。"))
			return
		}
		_, _ = io.WriteString(w, authPageText(r, "GitHub authorization completed. Return to Learn-With-AI.", "GitHub 授权已完成。请回到 Learn-With-AI。"))
	})
	s.mux.HandleFunc("POST /v1/auth/github/email/send", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ FlowID, Verifier string }
		if !decode(w, r, &in, 4096) || !s.allowAuth(w, r, "github-email", in.FlowID, 5) {
			return
		}
		if err := s.accounts.SendGitHubConfirmation(r.Context(), in.FlowID, in.Verifier); err != nil {
			authError(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	s.mux.HandleFunc("POST /v1/auth/github/finish", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ FlowID, Verifier, Code string }
		if !decode(w, r, &in, 4096) {
			return
		}
		session, err := g.Finish(r.Context(), in.FlowID, in.Verifier, bearer(r))
		if errors.Is(err, store.ErrGitHubConfirmation) && in.Code != "" {
			if !s.allowAuth(w, r, "github-confirm", in.FlowID, 10) {
				return
			}
			if err := s.accounts.ConfirmGitHubEmail(r.Context(), in.FlowID, in.Verifier, in.Code); err != nil {
				authError(w, err)
				return
			}
			session, err = g.Finish(r.Context(), in.FlowID, in.Verifier, bearer(r))
		}
		switch {
		case errors.Is(err, store.ErrWaiting):
			w.WriteHeader(http.StatusAccepted)
		case errors.Is(err, store.ErrConflict):
			fail(w, http.StatusConflict, "github_link_required")
		case errors.Is(err, store.ErrGitHubConfirmation):
			fail(w, http.StatusConflict, "github_email_confirmation_required")
		case errors.Is(err, store.ErrCode):
			fail(w, http.StatusBadRequest, "github_verified_email_required")
		case errors.Is(err, store.ErrGitHub):
			fail(w, http.StatusUnauthorized, "github_authorization_failed")
		case errors.Is(err, store.ErrGitHubSession):
			fail(w, http.StatusUnauthorized, "login_required")
		default:
			writeSession(w, session, err)
		}
	})
}

// authPageText picks the callback page language from the browser's Accept-Language.
func authPageText(r *http.Request, english, chinese string) string {
	if prefersEnglish(r) {
		return english
	}
	return chinese
}

func prefersEnglish(r *http.Request) bool {
	for _, tag := range strings.Split(r.Header.Get("Accept-Language"), ",") {
		lang := strings.ToLower(strings.TrimSpace(strings.Split(tag, ";")[0]))
		if lang == "" {
			continue
		}
		return strings.HasPrefix(lang, "en")
	}
	return false
}
