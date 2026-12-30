package httpserver

import (
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"net/http"

	"errors"
	"github.com/xmz14/lll/backend-go/internal/httpx"

	"github.com/xmz14/lll/backend-go/internal/modules/projects"
)

func readStudyFolder(id string) (projects.FolderLayout, *projects.Folder, error) {
	store, err := projects.NewFolderStore()
	if err != nil {
		return projects.FolderLayout{}, nil, err
	}
	layout := store.Layout()
	for index := range layout.Folders {
		if layout.Folders[index].ID == id {
			return layout, &layout.Folders[index], nil
		}
	}
	return layout, nil, errors.New("study folder not found")
}

func studyFolderContext(folder *projects.Folder) any {
	if folder == nil {
		return nil
	}
	return map[string]string{"name": folder.Name}
}

// reserveStudyFolder runs under the project tree lock. Stale reservations are
// cleared by folder sync when the publication did not create a project.
func reserveStudyFolder(w http.ResponseWriter, id, slug string) bool {
	if id == "" {
		return true
	}
	layout, folder, err := readStudyFolder(id)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, i18n.Text("The directory to plan was not found.", "找不到要规划的目录。"))
		return false
	}
	if folder.MapProjectSlug == slug {
		return true
	}
	if folder.MapProjectSlug != "" {
		httpx.Error(w, http.StatusConflict, i18n.Text("This directory already has a course.", "这个目录已经有课程。"))
		return false
	}
	folder.MapProjectSlug = slug
	store, err := projects.NewFolderStore()
	if err == nil {
		_, err = store.Replace(layout)
	}
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, i18n.Text("The directory cannot be bound right now.", "暂时无法绑定目录。"))
		return false
	}
	return true
}
