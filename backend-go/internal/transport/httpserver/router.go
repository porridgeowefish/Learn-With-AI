// Package httpserver adapts the current learning application's HTTP protocols.
package httpserver

import (
	"github.com/xmz14/lll/backend-go/internal/httpx"
	"github.com/xmz14/lll/backend-go/internal/platform/workspacegate"

	"github.com/xmz14/lll/backend-go/internal/modules/generation"
	"github.com/xmz14/lll/backend-go/internal/modules/projects"
	"github.com/xmz14/lll/backend-go/internal/modules/sources"
	"github.com/xmz14/lll/backend-go/internal/modules/teacher"
	"github.com/xmz14/lll/backend-go/internal/modules/treasures"
	paths "github.com/xmz14/lll/backend-go/internal/platform/filesystem"
	"net"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

type Server struct {
	treasures       *treasures.Store
	shutdown        func()
	teacher         *teacher.Service
	generation      *generation.Service
	lifecycle       *teacher.Lifecycle
	tools           *teacher.LearningTools
	summaries       *teacher.SummaryService
	sourceProcessor *sources.Processor
	broadcaster     *httpx.Broadcaster
	cache           *projects.Index

	transferCancellations sync.Map
	cloudLoginFlows       sync.Map
	googleLoginFlows      sync.Map
	chatMediaMu           sync.Map
	studyDocumentJobs     sync.Map
	studySessionsMu       sync.Mutex
	projectTreeMu         sync.Mutex
	mu                    sync.RWMutex
}
type Dependencies struct {
	Treasures       *treasures.Store
	Lifecycle       *teacher.Lifecycle
	Tools           *teacher.LearningTools
	Teacher         *teacher.Service
	Generation      *generation.Service
	SourceProcessor *sources.Processor
	Broadcaster     *httpx.Broadcaster
	Cache           *projects.Index
}

func New(deps Dependencies) *Server {
	if deps.Broadcaster == nil {
		deps.Broadcaster = httpx.NewBroadcaster()
	}
	if deps.Cache == nil {
		deps.Cache = projects.NewIndex()
	}
	if deps.Treasures == nil {
		deps.Treasures = treasures.New(paths.WORKSPACE)
	}
	return &Server{treasures: deps.Treasures, lifecycle: deps.Lifecycle, tools: deps.Tools, teacher: deps.Teacher, generation: deps.Generation, sourceProcessor: deps.SourceProcessor, broadcaster: deps.Broadcaster, cache: deps.Cache}
}
func (s *Server) Broadcaster() *httpx.Broadcaster { return s.broadcaster }
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/learning-assistant", s.handleLearningAssistant)
	mux.HandleFunc("GET /api/locale", s.getLocale)
	mux.HandleFunc("POST /api/locale", s.handleLocale)
	mux.HandleFunc("POST /api/learning-assistant/settlements", s.handleAssistantSettlements)
	mux.HandleFunc("POST /api/learning-assistant/courses", s.handleConfirmStudyCourse)
	mux.HandleFunc("POST /api/learning-assistant/attachments", s.handleStudyAttachment)
	mux.HandleFunc("GET /api/learning-assistant/attachments/{documentId}", s.handleStudyAttachmentStatus)
	mux.HandleFunc("POST /api/learning-assistant/transcribe", s.handleVoiceTranscription)
	mux.HandleFunc("GET /api/learning-assistant/sessions", s.handleStudySessions)
	mux.HandleFunc("GET /api/learning-assistant/sessions/{sessionId}", s.handleStudySessions)
	mux.HandleFunc("PUT /api/learning-assistant/sessions/{sessionId}", s.handleStudySessions)
	mux.HandleFunc("GET /api/learning-calendar", s.handleStudyCalendar)
	mux.HandleFunc("POST /api/projects/{id}/units/{topicId}/open", s.handleOpenStudyUnit)
	mux.HandleFunc("POST /api/projects/{id}/conversation/feedback", s.handleTeacherFeedback)
	mux.HandleFunc("POST /api/projects/{id}/conversation/comparison-vote", s.handleComparisonVote)
	mux.HandleFunc("GET /api/projects/{id}/teaching-summaries", s.teachingSummaries)
	mux.HandleFunc("GET /api/projects/{id}/course-summaries", s.courseSummaries)
	mux.HandleFunc("POST /api/projects/{id}/course-binding", s.confirmCourseBinding)
	mux.HandleFunc("POST /api/projects/{id}/teaching-summaries/{summaryId}/{action}", s.teachingSummaries)
	mux.HandleFunc("GET /api/learning/visuals/image", s.handleLearningVisual)
	mux.HandleFunc("GET /api/learning/visuals/metadata", s.handleLearningVisualMetadata)
	mux.HandleFunc("GET /api/settings/learning", s.learningProfile)
	mux.HandleFunc("PUT /api/settings/learning", s.learningProfile)
	mux.HandleFunc("GET /api/learning-memories", s.learningMemories)
	mux.HandleFunc("PUT /api/learning-memories/{memoryId}", s.learningMemories)
	mux.HandleFunc("DELETE /api/learning-memories/{memoryId}", s.learningMemories)
	mux.HandleFunc("POST /api/workspace/directories", workspaceDirectories)
	mux.HandleFunc("POST /api/workspace/export", s.transferExport)
	mux.HandleFunc("POST /api/workspace/import", s.transferImport)
	mux.HandleFunc("POST /api/workspace/import/cancel", s.cancelTransferImport)
	mux.HandleFunc("POST /api/workspace/move", s.transferMove)
	mux.HandleFunc("GET /api/treasures", s.handleTreasures)
	mux.HandleFunc("POST /api/treasures/rewards/{rewardId}/seen", s.handleTreasureSeen)
	mux.HandleFunc("GET /api/treasures/rewards/{rewardId}/source", s.handleTreasureSource)
	mux.HandleFunc("GET /api/health", s.handleHealth)
	mux.HandleFunc("POST /api/system/shutdown", s.handleShutdown)
	mux.HandleFunc("GET /api/settings/ask-ai", s.handleGetAskAiSettings)
	mux.HandleFunc("PUT /api/settings/ask-ai", s.handlePutAskAiSettings)
	mux.HandleFunc("POST /api/settings/ask-ai/probe", s.handleProbeAskAi)
	mux.HandleFunc("POST /api/model-connections/models", s.handleModelCatalog)
	mux.HandleFunc("GET /api/settings/siwc", s.handleSIWCStatus)
	mux.HandleFunc("POST /api/settings/siwc/start", s.handleSIWCStart)
	mux.HandleFunc("POST /api/settings/siwc/disconnect", s.handleSIWCDisconnect)
	mux.HandleFunc("GET /api/settings/siwc/models", s.handleSIWCModels)
	mux.HandleFunc("GET /api/cloud/account", s.handleCloudAccount)
	mux.HandleFunc("GET /api/cloud/daily-history", s.handleCloudDailyHistory)
	mux.HandleFunc("GET /api/cloud/models", s.handleCloudModels)
	mux.HandleFunc("GET /api/cloud/models/guest", s.handleCloudGuestModels)
	mux.HandleFunc("POST /api/cloud/{action}", s.handleCloudAction)
	mux.HandleFunc("GET /api/cloud/google-config", s.handleGoogleConfig)
	mux.HandleFunc("GET /api/cloud/google/callback", s.handleGoogleCallback)
	mux.HandleFunc("GET /api/settings/ai-services", s.handleGetAIServices)
	mux.HandleFunc("PUT /api/settings/ai-services", s.handlePutAIServices)
	mux.HandleFunc("POST /api/settings/ai-services/probe", s.handleProbeAIServices)
	mux.HandleFunc("GET /api/settings/appearance", s.handleGetAppearance)
	mux.HandleFunc("PUT /api/settings/appearance", s.handlePutAppearance)
	mux.HandleFunc("GET /api/activity", s.handleGetActivity)
	mux.HandleFunc("GET /api/usage/projects", s.handleListProjectUsage)
	mux.HandleFunc("GET /api/usage/teacher", s.handleListTeacherUsage)
	mux.HandleFunc("GET /api/projects", s.handleListProjects)
	mux.HandleFunc("POST /api/projects", s.handleCreateProject)
	mux.HandleFunc("DELETE /api/projects/{id}", s.handleDeleteProject)
	mux.HandleFunc("POST /api/project-type-advice", s.handleProjectTypeAdvice)
	mux.HandleFunc("GET /api/projects/{id}", s.handleGetProject)
	mux.HandleFunc("GET /api/projects/{id}/discipline-map", s.handleDisciplineMap)
	mux.HandleFunc("POST /api/projects/{id}/generation-jobs", s.handleCreateGeneration)
	mux.HandleFunc("GET /api/projects/{id}/generation-jobs", s.handleListGeneration)
	mux.HandleFunc("GET /api/projects/{id}/generation-jobs/{jobId}", s.handleGetGeneration)
	mux.HandleFunc("GET /api/projects/{id}/generation-jobs/{jobId}/candidate", s.handleGenerationCandidate)
	mux.HandleFunc("POST /api/projects/{id}/generation-jobs/{jobId}/cancel", s.handleCancelGeneration)
	mux.HandleFunc("POST /api/projects/{id}/generation-jobs/{jobId}/retry", s.handleRetryGeneration)
	mux.HandleFunc("GET /api/projects/{id}/learning-plan", s.handleGetDisciplineLearningPlan)
	mux.HandleFunc("PUT /api/projects/{id}/learning-plan", s.handlePutDisciplineLearningPlan)
	mux.HandleFunc("POST /api/projects/{id}/activity", s.handlePostActivity)
	mux.HandleFunc("GET /api/projects/{id}/conversation", s.handleGetConversation)
	mux.HandleFunc("GET /api/projects/{id}/conversation/instructions", s.handleConversationInstructions)
	mux.HandleFunc("GET /api/system/speech", s.handleSpeechCapability)
	mux.HandleFunc("GET /api/settings/speech", s.handleVoiceSettings)
	mux.HandleFunc("PUT /api/settings/speech", s.handleVoiceSettings)
	mux.HandleFunc("POST /api/projects/{id}/conversation/transcribe", s.handleVoiceTranscription)
	mux.HandleFunc("POST /api/projects/{id}/conversation/attachments", s.handleChatAttachment)
	mux.HandleFunc("GET /api/projects/{id}/conversation/attachments/{attachmentId}/file", s.handleChatAttachmentFile)
	mux.HandleFunc("PUT /api/projects/{id}/conversation/instructions", s.handleConversationInstructions)
	mux.HandleFunc("POST /api/projects/{id}/conversation/turns", s.handleTeacherTurn)
	mux.HandleFunc("POST /api/projects/{id}/conversation/opening", s.handleTeacherOpening)
	mux.HandleFunc("POST /api/projects/{id}/conversation/turns/queue", s.handleQueueTeacherTurn)
	mux.HandleFunc("POST /api/projects/{id}/conversation/queue/resume", s.handleResumeTeacherQueue)
	mux.HandleFunc("GET /api/projects/{id}/conversation/responses/active", s.handleActiveTeacherResponse)
	mux.HandleFunc("POST /api/projects/{id}/conversation/responses/{responseId}/stop", s.handleStopTeacherResponse)
	mux.HandleFunc("POST /api/projects/{id}/conversation/responses/{responseId}/regenerate", s.handleRegenerateTeacherResponse)
	mux.HandleFunc("POST /api/projects/{id}/conversation/queue/{queueId}/edit", s.handleEditQueuedTurn)
	mux.HandleFunc("POST /api/projects/{id}/conversation/queue/{queueId}/discard", s.handleDiscardQueuedTurn)
	mux.HandleFunc("POST /api/projects/{id}/conversation/queue/{queueId}/steer", s.handleSteerQueuedTurn)
	mux.HandleFunc("GET /api/projects/{id}/conversation/export.md", s.handleExportConversation)
	mux.HandleFunc("GET /api/projects/{id}/assets", s.handleListLearningAssets)
	mux.HandleFunc("GET /api/projects/{id}/assets/{assetKey}", s.handleGetLearningAsset)
	mux.HandleFunc("PUT /api/projects/{id}/assets/practice", s.handlePutLearningAsset)
	mux.HandleFunc("GET /api/projects/{id}/assets/{assetKey}/versions", s.handleListLearningAssetVersions)
	mux.HandleFunc("GET /api/projects/{id}/feynman/sessions", s.handleListFeynmanSessions)
	mux.HandleFunc("POST /api/projects/{id}/feynman/sessions", s.handleCreateFeynmanSession)
	mux.HandleFunc("POST /api/projects/{id}/feynman/sessions/{sessionId}/stream", s.handleFeynmanStream)
	mux.HandleFunc("GET /api/projects/{id}/assets/practice/rounds", s.handlePracticeRounds)
	mux.HandleFunc("GET /api/projects/{id}/assets/practice/results", s.handleListPracticeResults)
	mux.HandleFunc("PUT /api/projects/{id}/assets/practice/results/{versionId}", s.handlePutPracticeResult)
	mux.HandleFunc("DELETE /api/projects/{id}/assets/practice/results/{versionId}", s.handleDeletePracticeResult)
	mux.HandleFunc("GET /api/projects/{id}/sources", s.handleListSources)
	mux.HandleFunc("POST /api/projects/{id}/sources", s.handleUploadSource)
	mux.HandleFunc("POST /api/projects/{id}/sources/{sourceId}/retry", s.handleRetrySource)
	mux.HandleFunc("POST /api/projects/{id}/sources/{sourceId}/structure-jobs", s.handleCreateStructure)
	mux.HandleFunc("GET /api/projects/{id}/sources/{sourceId}/structure-jobs", s.handleListStructure)
	mux.HandleFunc("GET /api/projects/{id}/sources/{sourceId}/structure-jobs/{jobId}", s.handleGetStructure)
	mux.HandleFunc("POST /api/projects/{id}/sources/{sourceId}/structure-jobs/{jobId}/cancel", s.handleCancelStructure)
	mux.HandleFunc("GET /api/projects/{id}/sources/{sourceId}", s.handleGetSource)
	mux.HandleFunc("GET /api/projects/{id}/sources/{sourceId}/retrieval", s.handleSourceRetrievalStatus)
	mux.HandleFunc("DELETE /api/projects/{id}/sources/{sourceId}", s.handleDeleteSource)
	mux.HandleFunc("POST /api/projects/{id}/sources/{sourceId}/permanent-delete", s.handlePermanentDeleteSource)
	mux.HandleFunc("GET /api/preferences", s.handleGetPreferences)
	mux.HandleFunc("PUT /api/preferences", s.handlePutPreferences)
	mux.HandleFunc("POST /api/projects/{id}/assets/review/search", s.handleReviewSearch)
	mux.HandleFunc("GET /api/projects/{id}/assets/review/annotations", s.handleListAnnotations)
	mux.HandleFunc("POST /api/projects/{id}/assets/review/annotations", s.handleCreateAnnotation)
	mux.HandleFunc("PATCH /api/projects/{id}/assets/review/annotations/{annotationId}", s.handleUpdateAnnotation)
	mux.HandleFunc("DELETE /api/projects/{id}/assets/review/annotations/{annotationId}", s.handleDeleteAnnotation)
	mux.HandleFunc("GET /api/folders", s.handleGetFolders)
	mux.HandleFunc("PUT /api/folders", s.handlePutFolders)
	mux.HandleFunc("DELETE /api/folders/{id}", s.handleDeleteFolder)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		httpx.WriteJSON(w, 404, map[string]any{"error": "API route not found"})
	})
	mux.HandleFunc("/files/", func(w http.ResponseWriter, r *http.Request) { http.NotFound(w, r) })
	mux.HandleFunc("GET /api/events", s.broadcaster.SSEHandler(map[string]any{}))
	mux.Handle("/", spaHandler(paths.FRONTEND_ROOT, paths.FRONTEND_INDEX))
	previewFiles := http.FileServer(http.Dir(paths.FRONTEND_ROOT))
	return logging(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if IsHTMLPreviewHost(r.Host) {
			asset := strings.HasPrefix(r.URL.Path, "/assets/") && r.URL.Path == "/assets/"+path.Base(r.URL.Path) && strings.Contains(path.Base(r.URL.Path), ".")
			if r.Method != http.MethodGet && r.Method != http.MethodHead || (r.URL.Path != "/html-preview.html" && !asset) {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("X-Content-Type-Options", "nosniff")
			previewFiles.ServeHTTP(w, r)
			return
		}
		if r.URL.Path == "/html-preview.html" {
			http.NotFound(w, r)
			return
		}
		if strings.HasPrefix(r.URL.Path, "/api/") && r.URL.Path != "/api/events" && !strings.HasPrefix(r.URL.Path, "/api/workspace/") {
			release, err := workspacegate.Enter()
			if err != nil {
				httpx.Error(w, 409, err.Error())
				return
			}
			defer release()
		}
		_, pattern := mux.Handler(r)
		if strings.HasPrefix(r.URL.Path, "/api/projects/") && pattern != "/api/" && pattern != "/" {
			parts := strings.Split(strings.TrimPrefix(r.URL.Path, "/api/projects/"), "/")
			if len(parts) > 0 && parts[0] != "" {
				if !projects.ValidateSlug(parts[0]) {
					httpx.Error(w, 400, "invalid project")
					return
				}
				if _, err := projects.ReadProjectState(parts[0]); err != nil {
					learningWorkspaceError(w, err)
					return
				}
			}
		}
		mux.ServeHTTP(w, r)
	}))
}

// IsHTMLPreviewHost identifies the private static site before application routing.
func IsHTMLPreviewHost(authority string) bool {
	host, _, err := net.SplitHostPort(authority)
	if err != nil {
		host = authority
	}
	host = strings.ToLower(strings.TrimSuffix(host, "."))
	label, ok := strings.CutSuffix(host, ".localhost")
	id, prefix := strings.CutPrefix(label, "lll-preview-")
	return ok && prefix && len(id) == 32 && strings.Trim(id, "0123456789abcdef") == ""
}
func (s *Server) SetShutdownFunc(fn func())                         { s.mu.Lock(); s.shutdown = fn; s.mu.Unlock() }
func (s *Server) AttachSummaries(summaries *teacher.SummaryService) { s.summaries = summaries }
func (s *Server) Close() {
	if s.summaries != nil {
		_ = s.summaries.Close()
	}
	s.teachingLifecycle().Close()
	s.learningTools().Close()
	if s.generation != nil {
		s.generation.Close()
	}
	if s.sourceProcessor != nil {
		s.sourceProcessor.Close()
	}
}
func (s *Server) handleShutdown(w http.ResponseWriter, r *http.Request) {
	if !isLoopbackRemoteAddr(r.RemoteAddr) {
		httpx.Error(w, 403, "shutdown is only allowed from localhost")
		return
	}
	s.mu.RLock()
	shutdown := s.shutdown
	s.mu.RUnlock()
	if shutdown == nil {
		httpx.Error(w, 503, "shutdown handler is not configured")
		return
	}
	httpx.WriteJSON(w, 202, map[string]any{"shuttingDown": true})
	go shutdown()
}
func isLoopbackRemoteAddr(remote string) bool {
	host, _, err := net.SplitHostPort(remote)
	if err != nil {
		host = remote
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
func spaHandler(root, index string) http.Handler {
	files := http.FileServer(http.Dir(root))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.Contains(r.URL.Path, "..") {
			http.NotFound(w, r)
			return
		}
		full := filepath.Join(root, filepath.FromSlash(r.URL.Path))
		if info, err := os.Stat(full); err == nil && !info.IsDir() {
			files.ServeHTTP(w, r)
			return
		}
		if strings.Contains(filepath.Base(r.URL.Path), ".") {
			http.NotFound(w, r)
			return
		}
		http.ServeFile(w, r, index)
	})
}
func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	count := 0
	if s.cache != nil {
		if err := s.cache.Rebuild(); err != nil {
			println("health: project index:", err.Error())
		}
		count = len(s.cache.All())
	}
	httpx.WriteJSON(w, 200, map[string]any{"ok": true, "workspace": paths.WORKSPACE, "stats": map[string]any{"projects": count}})
}
func logging(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		start := time.Now()
		next.ServeHTTP(w, r)
		if strings.HasPrefix(r.URL.Path, "/api/") {
			println(r.Method, r.URL.Path, time.Since(start).String())
		}
	})
}
