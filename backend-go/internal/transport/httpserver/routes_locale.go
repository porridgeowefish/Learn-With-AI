package httpserver

import (
	"encoding/json"
	"io"
	"mime"
	"net/http"
	"strings"

	"github.com/xmz14/lll/backend-go/internal/platform/config"
)

// prefersEnglish reads the first Accept-Language tag; browser callbacks
// (OAuth pages, exports) follow the browser locale independently of the
// persisted app locale.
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

func googleCallbackText(r *http.Request, english, chinese string) string {
	if prefersEnglish(r) {
		return english
	}
	return chinese
}

func (s *Server) getLocale(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(map[string]string{"locale": config.SavedLocale()})
}

// handleLocale persists the interface locale so native desktop surfaces
// (tray menu, startup dialogs) render in the language the learner chose.
func (s *Server) handleLocale(w http.ResponseWriter, r *http.Request) {
	mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if !chatMediaOrigin(r) || mediaType != "application/json" {
		http.Error(w, `{"error":{"code":"forbidden"}}`, http.StatusForbidden)
		return
	}
	var in struct {
		Locale string `json:"locale"`
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4096))
	if err != nil || json.Unmarshal(body, &in) != nil {
		http.Error(w, `{"error":{"code":"invalid_body"}}`, http.StatusBadRequest)
		return
	}
	if in.Locale != "en" && in.Locale != "zh" {
		http.Error(w, `{"error":{"code":"invalid_locale"}}`, http.StatusBadRequest)
		return
	}
	if err := config.SetLocaleUI(in.Locale); err != nil {
		http.Error(w, `{"error":{"code":"locale_write_failed"}}`, http.StatusInternalServerError)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
