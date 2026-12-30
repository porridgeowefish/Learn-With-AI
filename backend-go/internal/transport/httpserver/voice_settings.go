package httpserver

import (
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"mime"
	"net"
	"net/http"

	"github.com/xmz14/lll/backend-go/internal/httpx"
	"github.com/xmz14/lll/backend-go/internal/modules/teacher"
)

func (s *Server) handleVoiceSettings(w http.ResponseWriter, r *http.Request) {
	host, _, err := net.SplitHostPort(r.Host)
	if err != nil {
		host = r.Host
	}
	ip := net.ParseIP(host)
	if !isLoopbackRemoteAddr(r.RemoteAddr) || (host != "localhost" && (ip == nil || !ip.IsLoopback())) {
		httpx.Error(w, http.StatusForbidden, i18n.Text("Open app settings on this computer.", "请在这台电脑上打开应用设置。"))
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	if r.Method == http.MethodGet {
		settings, err := teacher.ReadVoiceSettings()
		if err != nil {
			httpx.Error(w, http.StatusInternalServerError, i18n.Text("Voice settings could not be read.", "暂时无法读取语音设置。"))
			return
		}
		httpx.WriteJSON(w, http.StatusOK, settings)
		return
	}

	mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if !chatMediaOrigin(r) || mediaType != "application/json" {
		httpx.Error(w, http.StatusForbidden, i18n.Text("Update voice settings from the app page.", "请从应用页面更新语音设置。"))
		return
	}
	var settings teacher.VoiceSettings
	if err := httpx.ReadJSON(r, &settings); err != nil {
		httpx.Error(w, http.StatusBadRequest, i18n.Text("Invalid voice settings format.", "语音设置格式有误。"))
		return
	}
	saved, err := teacher.SaveVoiceSettings(r.Context(), settings)
	if err != nil {
		httpx.Error(w, http.StatusBadRequest, err.Error())
		return
	}
	httpx.WriteJSON(w, http.StatusOK, saved)
}
