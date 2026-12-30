// Package teacher is the public boundary for teaching conversations and AI providers.
package teacher

import (
	"context"
	"errors"
	ai "github.com/xmz14/lll/backend-go/internal/modules/ai"
	"github.com/xmz14/lll/backend-go/internal/modules/sources"
	"github.com/xmz14/lll/backend-go/internal/modules/teacher/internal/speech"
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"strings"

	conversation "github.com/xmz14/lll/backend-go/internal/modules/teacher/internal/conversation"

	service "github.com/xmz14/lll/backend-go/internal/modules/teacher/internal/service"
	usage "github.com/xmz14/lll/backend-go/internal/modules/teacher/internal/usagestore"
	websearch "github.com/xmz14/lll/backend-go/internal/modules/teacher/internal/websearch"
)

const (
	ConversationSchemaVersion = conversation.SchemaVersion
)

type (
	StreamFrame     = service.StreamFrame
	TurnInput       = service.TurnInput
	Service         = service.Service
	ActiveResponse  = service.ActiveResponse
	ActiveResponses = service.ActiveResponses

	Block             = conversation.Block
	Message           = conversation.Message
	CreditUsage       = conversation.CreditUsage
	ConversationEvent = conversation.Event
	ConversationMeta  = conversation.Meta
	Unit              = conversation.Unit
	Projection        = conversation.Projection
	TaskLink          = conversation.TaskLink
	SequencedMessage  = conversation.SequencedMessage
	ResponseRecord    = conversation.ResponseRecord
	ResponseInfo      = conversation.ResponseInfo
	ReadingCoverage   = conversation.ReadingCoverage
	QueueItem         = conversation.QueueItem
	PromotedTurn      = conversation.PromotedTurn
	ConversationStore = conversation.Store
	UsageRecord       = usage.Record
	UsageConversation = usage.Conversation
)

// ErrQueueItemNotFound marks queue operations against an item that already
// left the queue (promoted or discarded).
var ErrQueueItemNotFound = conversation.ErrQueueItemNotFound
var ErrFeedbackNotFound = conversation.ErrFeedbackNotFound
var ErrComparisonPending = conversation.ErrComparisonPending

var ProviderFailureCode = service.ProviderFailureCode

func New(gateway ai.Gateway) *Service { return service.New(gateway) }

const FeynmanFinishRequest = service.FeynmanFinishRequest

var FeynmanOpening = service.FeynmanOpening

func FeynmanSystemPrompt(review string) string { return service.FeynmanSystemPrompt(review) }

type WebSearcher = websearch.Searcher
type WebSearchResult = websearch.Result

func WebSearchTool() ai.Tool                               { return service.WebSearchTool() }
func FormatSearchResults(results []WebSearchResult) string { return websearch.FormatResults(results) }

func ConfiguredWebSearch() WebSearcher { return websearch.Configured() }

func ConfiguredYuanbaoSearch() WebSearcher { return websearch.ConfiguredYuanbao() }

var SearchFromSettings = websearch.FromSettings

func NewActiveResponses() *ActiveResponses { return service.NewActiveResponses() }

func NewConversation(slug string) (*ConversationStore, error) { return conversation.New(slug) }

func StageExampleExchange(root, slug, operationID, question, answer string) error {
	return conversation.StageExampleExchange(root, slug, operationID, question, answer)
}

type ChatAttachment = conversation.Attachment
type SpeechCapability = speech.Capability
type VoiceSettings = speech.VoiceSettings

var ReadVoiceSettings = speech.VoiceConfiguration
var SaveVoiceSettings = speech.SaveVoiceConfiguration

const MaxChatAttachmentBytes = conversation.MaxAttachmentBytes

func LocalSpeechCapability(ctx context.Context) SpeechCapability { return speech.ProbeVoice(ctx) }

// TranscribeVoice recognizes a bounded chunk without creating a chat attachment.
// A recording may submit any number of chunks; the client owns their order.
func TranscribeVoice(ctx context.Context, data []byte) (string, error) {
	return speech.RecognizeVoice(ctx, "auto", data)
}
func ParseChatAttachment(ctx context.Context, slug, name, language string, data []byte) (ChatAttachment, error) {
	st, err := conversation.New(slug)
	if err != nil {
		return ChatAttachment{}, err
	}
	return st.AddAttachment(ctx, name, language, data, extractChatMedia)
}

func ExtractChatAttachment(ctx context.Context, name, language string, data []byte) (ChatAttachment, error) {
	attachment, _, err := conversation.ExtractMediaAttachment(ctx, name, language, data, extractChatMedia)
	return attachment, err
}

func extractChatMedia(ctx context.Context, kind, language string, data []byte) (string, error) {
	if kind == "audio" {
		return speech.RecognizeVoice(ctx, language, data)
	}
	text, err := sources.ExtractChatImage(ctx, data, language)
	if err != nil {
		if strings.Contains(err.Error(), "limit") {
			return "", errors.New(i18n.Text("The image exceeds the system OCR limit; reduce it and retry.", "图片尺寸超过系统OCR限制，请缩小图片后重试"))
		}
		return "", errors.New(i18n.Text("System text extraction is unavailable; install a Chinese or English OCR language pack and retry.", "系统文字提取不可用，请安装中文或英文OCR语言包后重试"))
	}
	return text, nil
}

func ListTeacherUsage() ([]UsageConversation, error) { return usage.ListAll() }

func ReconcileAllInterruptedResponses() { conversation.ReconcileAllInterruptedResponses() }

type ProjectUsage = usage.ProjectUsage

func ListProjectUsage() ([]ProjectUsage, error) { return usage.ListProjects() }

func RecordTeacherUsage(slug string, record UsageRecord) error { return usage.Append(slug, record) }

var PrepareImportedConversation = conversation.PrepareImportedConversation

var IsExtractedMediaText = conversation.IsExtractedMediaText

func BuildFeynmanComposition(ctx context.Context, review string) (ai.ComposedPrompt, error) {
	return service.BuildFeynmanComposition(ctx, review)
}

func LimitSearchText(text string, limit int) string { return websearch.LimitText(text, limit) }
