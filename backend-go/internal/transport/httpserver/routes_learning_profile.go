package httpserver

import (
	"github.com/xmz14/lll/backend-go/internal/httpx"
	ai "github.com/xmz14/lll/backend-go/internal/modules/ai"
	"github.com/xmz14/lll/backend-go/internal/modules/learningprofile"
	"github.com/xmz14/lll/backend-go/internal/modules/teacher"
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"net/http"
)

func (s *Server) learningProfile(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	st, e := learningprofile.Read()
	if e != nil {
		learningWorkspaceError(w, e)
		return
	}
	if r.Method == "PUT" {
		var cfg learningprofile.Settings
		if e = httpx.ReadJSON(r, &cfg); e != nil {
			httpx.Error(w, 400, i18n.Text("Invalid config format.", "配置格式无效"))
			return
		}
		if st.Settings.Search.Enabled && !cfg.Search.Enabled {
			cfg.Search = st.Settings.Search
		}
		if cfg.Search.APIKey == "" && cfg.Search.Provider == st.Settings.Search.Provider {
			cfg.Search.APIKey = st.Settings.Search.APIKey
		}
		// HasKey is a derived response field. In particular, Plan credentials
		// live on the model connection, so its stored value may differ from GET.
		// Saving unrelated preferences must not consume search quota or disable
		// a working search connection when a verification request would fail.
		requestedSearch, previousSearch := cfg.Search, st.Settings.Search
		requestedSearch.HasKey, previousSearch.HasKey = false, false
		if cfg.Search.Enabled && (!previousSearch.Enabled || requestedSearch != previousSearch) {
			search := teacher.SearchFromSettings(cfg.Search)
			if search == nil {
				cfg.Search = st.Settings.Search
				_ = learningprofile.SaveSettings(cfg)
				httpx.Error(w, 400, i18n.Text("Finish the search configuration before enabling it.", "请完成搜索配置后再开启"))
				return
			}
			if _, e = search.Search(r.Context(), "OpenAI official website"); e != nil {
				cfg.Search = st.Settings.Search
				_ = learningprofile.SaveSettings(cfg)
				httpx.Error(w, 400, i18n.Text("Search verification failed; the previous config was kept: ", "搜索验证失败，已保留原配置：")+e.Error())
				return
			}
		}
		if e = learningprofile.SaveSettings(cfg); e != nil {
			httpx.Error(w, 400, e.Error())
			return
		}
		st, e = learningprofile.Read()
		if e != nil {
			learningWorkspaceError(w, e)
			return
		}
	}
	st.Settings.Search.HasKey = st.Settings.Search.APIKey != "" || (st.Settings.Search.Provider == "zhipu-plan" && learningprofile.PlanProvider(st.Settings.Search.ProviderID) != nil)
	st.Settings.Search.APIKey = ""
	capabilities := map[string][]string{}
	if cfg, e := ai.LoadConfig(); e == nil && cfg != nil {
		for _, p := range cfg.Providers {
			capabilities[p.ID] = ai.ReasoningCapabilities(p)
		}
	}
	httpx.WriteJSON(w, 200, map[string]any{"settings": st.Settings, "capabilities": capabilities})
}
func (s *Server) learningMemories(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	var e error
	if r.Method == "DELETE" {
		e = learningprofile.DeleteMemory(r.PathValue("memoryId"))
	}
	if r.Method == "PUT" {
		var in struct {
			Text string `json:"text"`
		}
		e = httpx.ReadJSON(r, &in)
		if e == nil {
			e = learningprofile.EditMemory(r.PathValue("memoryId"), in.Text)
		}
	}
	if e != nil {
		httpx.Error(w, 400, e.Error())
		return
	}
	st, e := learningprofile.Read()
	if e != nil {
		learningWorkspaceError(w, e)
		return
	}
	httpx.WriteJSON(w, 200, map[string]any{"memories": st.Memories, "lastError": st.LastError})
}
