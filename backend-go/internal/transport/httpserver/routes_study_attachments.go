package httpserver

import (
	"context"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/xmz14/lll/backend-go/internal/httpx"
	"github.com/xmz14/lll/backend-go/internal/modules/ai"
	"github.com/xmz14/lll/backend-go/internal/modules/sources"
	"github.com/xmz14/lll/backend-go/internal/modules/teacher"
)

const (
	maxStudyAttachmentBytes  = 100 << 20
	maxStudyAttachmentTokens = 3600
	maxStudyAttachments      = 32
)

type studyAttachment struct {
	Name string `json:"name"`
	Kind string `json:"kind,omitempty"`
	Text string `json:"text"`
}

func (s *Server) handleStudyAttachment(w http.ResponseWriter, r *http.Request) {
	if !chatMediaOrigin(r) {
		httpx.Error(w, http.StatusForbidden, "请从应用页面上传聊天附件")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 100*time.Second)
	defer cancel()
	r.Body = http.MaxBytesReader(w, r.Body, maxStudyAttachmentBytes+(64<<10))
	form, err := r.MultipartReader()
	if err != nil {
		httpx.Error(w, http.StatusBadRequest, "请选择要发送给学习助手的文件。")
		return
	}
	part, err := form.NextPart()
	if err != nil || part.FormName() != "file" || part.FileName() == "" {
		httpx.Error(w, http.StatusBadRequest, "请选择要发送给学习助手的文件。")
		return
	}
	defer part.Close()
	name := filepath.Base(part.FileName())
	if !sources.SupportsChatDocument(name) {
		lock := s.chatMediaLock("")
		lock.Lock()
		defer lock.Unlock()
		data, err := io.ReadAll(io.LimitReader(part, teacher.MaxChatAttachmentBytes+1))
		if err != nil || len(data) > teacher.MaxChatAttachmentBytes {
			httpx.Error(w, http.StatusBadRequest, "图片或音频不得超过20MiB")
			return
		}
		media, err := teacher.ExtractChatAttachment(ctx, name, "auto", data)
		if err != nil {
			httpx.Error(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		if media.Status == "empty" {
			httpx.Error(w, http.StatusUnprocessableEntity, "附件未识别到文字，请使用清晰的图片或录音。")
			return
		}
		httpx.WriteJSON(w, http.StatusOK, studyAttachment{Name: media.Name, Kind: media.Kind, Text: ai.TruncateTokens(media.Text, maxStudyAttachmentTokens)})
		return
	}
	file, err := os.CreateTemp("", "lwa-study-attachment-*")
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, "暂时无法接收附件。")
		return
	}
	defer os.Remove(file.Name())
	size, copyErr := io.Copy(file, io.LimitReader(part, maxStudyAttachmentBytes+1))
	closeErr := file.Close()
	if size > maxStudyAttachmentBytes {
		httpx.Error(w, http.StatusRequestEntityTooLarge, "单份附件不能超过 100 MiB。")
		return
	}
	if copyErr != nil || closeErr != nil {
		httpx.Error(w, http.StatusBadRequest, "这份附件没有上传完整，请重试。")
		return
	}
	content, err := sources.ExtractChatDocument(ctx, file.Name(), name)
	if err != nil {
		httpx.Error(w, http.StatusUnprocessableEntity, "未能读取附件正文。请检查文档是否损坏、加密，或本机是否支持扫描页 OCR。")
		return
	}
	httpx.WriteJSON(w, http.StatusOK, studyAttachment{Name: name, Kind: "source", Text: ai.TruncateTokens(content, maxStudyAttachmentTokens)})
}
