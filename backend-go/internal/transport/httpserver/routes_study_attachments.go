package httpserver

import (
	"context"
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"time"

	"github.com/xmz14/lll/backend-go/internal/httpx"
	"github.com/xmz14/lll/backend-go/internal/idgen"
	"github.com/xmz14/lll/backend-go/internal/modules/sources"
	"github.com/xmz14/lll/backend-go/internal/modules/teacher"
	"github.com/xmz14/lll/backend-go/internal/platform/workspacegate"
)

const maxStudyAttachmentBytes = 100 << 20

type studyAttachment struct {
	Name       string `json:"name"`
	Kind       string `json:"kind,omitempty"`
	Text       string `json:"text"`
	DocumentID string `json:"documentId,omitempty"`
	Status     string `json:"status,omitempty"`
	Units      int    `json:"units,omitempty"`
	Unread     []int  `json:"unread,omitempty"`
	Partial    bool   `json:"partial,omitempty"`
	Error      string `json:"error,omitempty"`
}

func (s *Server) handleStudyAttachment(w http.ResponseWriter, r *http.Request) {
	if !chatMediaOrigin(r) {
		httpx.Error(w, http.StatusForbidden, i18n.Text("Upload chat attachments from the app page.", "请从应用页面上传聊天附件"))
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, maxStudyAttachmentBytes+(64<<10))
	form, err := r.MultipartReader()
	if err != nil {
		httpx.Error(w, http.StatusBadRequest, i18n.Text("Choose the files to send to the learning assistant.", "请选择要发送给学习助手的文件。"))
		return
	}
	part, err := form.NextPart()
	if err != nil || part.FormName() != "file" || part.FileName() == "" {
		httpx.Error(w, http.StatusBadRequest, i18n.Text("Choose the files to send to the learning assistant.", "请选择要发送给学习助手的文件。"))
		return
	}
	defer part.Close()
	name := filepath.Base(part.FileName())
	if !sources.SupportsChatDocument(name) {
		ctx, cancel := context.WithTimeout(r.Context(), 100*time.Second)
		defer cancel()
		lock := s.chatMediaLock("")
		lock.Lock()
		defer lock.Unlock()
		data, err := io.ReadAll(io.LimitReader(part, teacher.MaxChatAttachmentBytes+1))
		if err != nil || len(data) > teacher.MaxChatAttachmentBytes {
			httpx.Error(w, http.StatusBadRequest, i18n.Text("Images or audio must not exceed 20 MiB.", "图片或音频不得超过20MiB"))
			return
		}
		media, err := teacher.ExtractChatAttachment(ctx, name, "auto", data)
		if err != nil {
			httpx.Error(w, http.StatusUnprocessableEntity, err.Error())
			return
		}
		if media.Status == "empty" {
			httpx.Error(w, http.StatusUnprocessableEntity, i18n.Text("No text was recognized in the attachment; use a clearer image or recording.", "附件未识别到文字，请使用清晰的图片或录音。"))
			return
		}
		httpx.WriteJSON(w, http.StatusOK, studyAttachment{Name: media.Name, Kind: media.Kind, Text: media.Text})
		return
	}
	file, err := os.CreateTemp("", "lwa-study-attachment-*")
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, i18n.Text("Attachments cannot be received right now.", "暂时无法接收附件。"))
		return
	}
	size, copyErr := io.Copy(file, io.LimitReader(part, maxStudyAttachmentBytes+1))
	closeErr := file.Close()
	if size > maxStudyAttachmentBytes {
		_ = os.Remove(file.Name())
		httpx.Error(w, http.StatusRequestEntityTooLarge, i18n.Text("A single attachment must not exceed 100 MiB.", "单份附件不能超过 100 MiB。"))
		return
	}
	if copyErr != nil || closeErr != nil {
		_ = os.Remove(file.Name())
		httpx.Error(w, http.StatusBadRequest, i18n.Text("The attachment upload was incomplete; please retry.", "这份附件没有上传完整，请重试。"))
		return
	}
	id := idgen.New("studyfile")
	storePath, err := studyDocumentPath(id)
	if err != nil {
		_ = os.Remove(file.Name())
		httpx.Error(w, http.StatusInternalServerError, i18n.Text("Could not save the source content.", "无法保存资料正文。"))
		return
	}
	attachment := studyAttachment{Name: name, Kind: "source", DocumentID: id, Status: "processing"}
	if r.Header.Get("Prefer") == "respond-async" {
		s.studyDocumentJobs.Store(storePath, attachment)
		release := workspacegate.Continue()
		go func() {
			defer release()
			defer os.Remove(file.Name())
			finished := parseStudyAttachment(context.Background(), attachment, file.Name(), storePath)
			if finished.Status == "failed" {
				// Keep the short failure result available to the polling client.
				if err := storeStudyDocument(storePath, storedStudyDocument{Attachment: finished}); err != nil {
					s.studyDocumentJobs.Store(storePath, finished)
					return
				}
			}
			s.studyDocumentJobs.Delete(storePath)
		}()
		httpx.WriteJSON(w, http.StatusAccepted, attachment)
		return
	}
	defer os.Remove(file.Name())
	result := parseStudyAttachment(r.Context(), attachment, file.Name(), storePath)
	if result.Status == "failed" {
		httpx.Error(w, http.StatusUnprocessableEntity, result.Error)
		return
	}
	httpx.WriteJSON(w, http.StatusOK, result)
}
