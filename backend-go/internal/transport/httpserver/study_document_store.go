package httpserver

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"regexp"

	"github.com/xmz14/lll/backend-go/internal/httpx"
	"github.com/xmz14/lll/backend-go/internal/modules/sources"
	"github.com/xmz14/lll/backend-go/internal/platform/filesystem"
)

type storedStudyDocument struct {
	Attachment studyAttachment `json:"attachment"`
	Content    string          `json:"content,omitempty"`
}

var studyDocumentID = regexp.MustCompile(`^studyfile_[0-9A-HJKMNP-TV-Z]{26}$`)

func studyDocumentPath(id string) (string, error) {
	if !studyDocumentID.MatchString(id) {
		return "", errors.New("invalid study document ID")
	}
	dir := filepath.Join(filesystem.WORKSPACE, ".study-attachments")
	info, err := os.Lstat(dir)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	if err == nil && (!info.IsDir() || info.Mode()&os.ModeSymlink != 0) {
		return "", errors.New("invalid study attachment directory")
	}
	return filepath.Join(dir, id+".json"), nil
}

func storeStudyDocument(path string, document storedStudyDocument) error {
	return filesystem.StoreJSON(path, document)
}

func readStudyDocument(path string) (storedStudyDocument, error) {
	var document storedStudyDocument
	info, err := os.Lstat(path)
	if err != nil {
		return document, err
	}
	if !info.Mode().IsRegular() {
		return document, errors.New("invalid study attachment file")
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return document, err
	}
	err = json.Unmarshal(raw, &document)
	return document, err
}

func parseStudyAttachment(ctx context.Context, attachment studyAttachment, original, destination string) studyAttachment {
	document, err := sources.ParseChatDocument(ctx, original, attachment.Name)
	if err != nil {
		attachment.Status = "failed"
		switch sources.ChatDocumentErrorCode(err) {
		case "ppt_converter_unavailable":
			attachment.Error = "旧版 PPT 需要本机 LibreOffice Impress，也可以先另存为 PPTX。"
		case "resource_limit":
			attachment.Error = "资料超出了本机解析器的资源保护范围，正文没有被保存。"
		case "ppt_conversion_failed":
			attachment.Error = "LibreOffice 未能转换旧版 PPT，请尝试用 PowerPoint 或 Impress 打开并另存为 PPTX。"
		case "parse_cancelled":
			attachment.Error = "本机解析工具未能在可用时间内完成。这份资料尚未解析成功。"
		case "encrypted_document":
			attachment.Error = "资料已加密，请上传解密后的副本。"
		default:
			attachment.Error = "未能读取正文，请检查文件是否损坏，或本机是否支持资料所需的 OCR。"
		}
		return attachment
	}
	attachment.Status, attachment.Units, attachment.Unread, attachment.Partial = "ready", document.Units, document.Unread, document.Partial
	if err := storeStudyDocument(destination, storedStudyDocument{Attachment: attachment, Content: document.Content}); err != nil {
		attachment.Status, attachment.Error = "failed", "资料正文未能保存，请重试。"
	}
	return attachment
}

func (s *Server) handleStudyAttachmentStatus(w http.ResponseWriter, r *http.Request) {
	path, err := studyDocumentPath(r.PathValue("documentId"))
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "找不到这份资料。")
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	if pending, ok := s.studyDocumentJobs.Load(path); ok {
		httpx.WriteJSON(w, http.StatusOK, pending)
		return
	}
	document, err := readStudyDocument(path)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, "资料解析结果不可用，请重新上传。")
		return
	}
	httpx.WriteJSON(w, http.StatusOK, document.Attachment)
}
