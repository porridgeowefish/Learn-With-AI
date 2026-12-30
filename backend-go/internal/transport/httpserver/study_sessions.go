package httpserver

import (
	"bytes"
	"encoding/json"
	"errors"
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"

	"github.com/xmz14/lll/backend-go/internal/httpx"
	paths "github.com/xmz14/lll/backend-go/internal/platform/filesystem"
)

const maxStudySessionBytes = 16 << 20

var studySessionID = regexp.MustCompile(`^(?:original|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$`)
var studySessionFolder = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,128}$`)

type studySessionSummary struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	UpdatedAt int64  `json:"updatedAt"`
}

type studySession struct {
	studySessionSummary
	Messages json.RawMessage   `json:"messages"`
	Review   json.RawMessage   `json:"review,omitempty"`
	Model    string            `json:"model,omitempty"`
	Efforts  map[string]string `json:"efforts,omitempty"`
}

func (s *Server) handleStudySessions(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	scope := "workspace"
	if folder := r.URL.Query().Get("folderId"); folder != "" {
		if !studySessionFolder.MatchString(folder) {
			httpx.Error(w, http.StatusBadRequest, i18n.Text("Invalid study catalog.", "学习目录无效。"))
			return
		}
		scope = "folder-" + folder
	}
	dir := filepath.Join(paths.WORKSPACE, "learning-assistant", scope)
	id := r.PathValue("sessionId")
	if id == "" {
		entries, err := os.ReadDir(dir)
		if err != nil && !errors.Is(err, os.ErrNotExist) {
			httpx.Error(w, http.StatusInternalServerError, i18n.Text("Could not read session history.", "无法读取历史会话。"))
			return
		}
		summaries := make([]studySessionSummary, 0, len(entries))
		for _, entry := range entries {
			name := entry.Name()
			if filepath.Ext(name) != ".json" || !studySessionID.MatchString(name[:len(name)-5]) || !entry.Type().IsRegular() {
				continue
			}
			if data, err := os.ReadFile(filepath.Join(dir, name)); err == nil {
				var summary studySessionSummary
				if json.Unmarshal(data, &summary) == nil {
					summaries = append(summaries, summary)
				}
			}
		}
		httpx.WriteJSON(w, http.StatusOK, summaries)
		return
	}
	if !studySessionID.MatchString(id) {
		httpx.Error(w, http.StatusBadRequest, i18n.Text("Invalid session number.", "会话编号无效。"))
		return
	}
	path := filepath.Join(dir, id+".json")
	if r.Method == http.MethodGet {
		data, err := os.ReadFile(path)
		if errors.Is(err, os.ErrNotExist) {
			httpx.WriteJSON(w, http.StatusOK, nil)
		} else if err != nil {
			httpx.Error(w, http.StatusInternalServerError, i18n.Text("Could not open the session.", "无法打开历史会话。"))
		} else {
			w.Header().Set("Content-Type", "application/json; charset=utf-8")
			_, _ = w.Write(data)
		}
		return
	}
	var session studySession
	data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxStudySessionBytes))
	if err != nil || json.Unmarshal(data, &session) != nil || session.ID != id ||
		session.Title == "" || len([]rune(session.Title)) > 72 || session.UpdatedAt <= 0 ||
		len(session.Messages) == 0 || session.Messages[0] != '[' {
		httpx.Error(w, http.StatusBadRequest, i18n.Text("Session data is invalid or too large.", "会话资料无效或过大。"))
		return
	}
	s.studySessionsMu.Lock()
	defer s.studySessionsMu.Unlock()
	old, err := os.ReadFile(path)
	if err == nil {
		if bytes.Equal(old, data) {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		var summary studySessionSummary
		if json.Unmarshal(old, &summary) == nil && summary.UpdatedAt >= session.UpdatedAt {
			httpx.Error(w, http.StatusConflict, i18n.Text("The session was updated elsewhere; reopen it.", "会话已有更新，请重新打开。"))
			return
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		httpx.Error(w, http.StatusInternalServerError, i18n.Text("Could not read the original session.", "无法读取原会话。"))
		return
	}
	if err := paths.AtomicWriteFile(path, data, 0o600); err != nil {
		httpx.Error(w, http.StatusInternalServerError, i18n.Text("Could not save the session history.", "无法保存历史会话。"))
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
