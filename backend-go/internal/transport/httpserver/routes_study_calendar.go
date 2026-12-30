package httpserver

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/xmz14/lll/backend-go/internal/httpx"
	"github.com/xmz14/lll/backend-go/internal/modules/generation"
	"github.com/xmz14/lll/backend-go/internal/modules/projects"
	"github.com/xmz14/lll/backend-go/internal/modules/teacher"
	"github.com/xmz14/lll/backend-go/internal/platform/filesystem"
)

type studyUnit struct {
	Title      string   `json:"title"`
	Goal       string   `json:"goal"`
	Steps      []string `json:"steps,omitempty"`
	ReviewTask string   `json:"reviewTask"`
	Date       string   `json:"date"`
}

type studyCourse struct {
	Title       string      `json:"title"`
	StartDate   string      `json:"startDate"`
	Weekdays    []int       `json:"weekdays"`
	UnitsPerDay int         `json:"unitsPerDay,omitempty"`
	Units       []studyUnit `json:"units"`
}

type studyEvent struct {
	ID        string `json:"id"`
	Kind      string `json:"kind"`
	Date      string `json:"date"`
	Title     string `json:"title"`
	Detail    string `json:"detail,omitempty"`
	Course    string `json:"course,omitempty"`
	Slug      string `json:"slug,omitempty"`
	TopicID   string `json:"topicId,omitempty"`
	TaskID    string `json:"taskId,omitempty"`
	Completed bool   `json:"completed"`
}

func studyLocation(name string) *time.Location {
	if name != "" {
		if location, err := time.LoadLocation(name); err == nil {
			return location
		}
	}
	return time.Local
}

func (c *studyCourse) prepare(today time.Time) error {
	c.Title = strings.TrimSpace(strings.Split(strings.ReplaceAll(c.Title, "：", ":"), ":")[0])
	if !validStudyTitle(c.Title) || len(c.Units) == 0 || len(c.Units) > 40 {
		return errors.New(i18n.Text("The study plan needs a topic and 1 to 40 units.", "学习方案需要一个主题和 1 至 40 个单元。"))
	}
	cursor, err := time.Parse(time.DateOnly, c.StartDate)
	if err != nil || len(c.Weekdays) == 0 || len(c.Weekdays) > 7 {
		return errors.New(i18n.Text("Choose a valid start date and study days.", "请选择有效的开始日期和学习日。"))
	}
	if c.StartDate > today.AddDate(2, 0, 0).Format(time.DateOnly) {
		return errors.New(i18n.Text("The study start date is more than two years away.", "学习开始日期超出两年。"))
	}
	for _, weekday := range c.Weekdays {
		if weekday < 0 || weekday > 6 {
			return errors.New(i18n.Text("Choose valid study days.", "请选择有效的学习日。"))
		}
	}
	if c.UnitsPerDay < 0 || c.UnitsPerDay > 40 {
		return errors.New(i18n.Text("At most 40 units per day.", "每天最多安排 40 个单元。"))
	}
	count := 0
	titles := map[string]bool{}
	for i := range c.Units {
		u := &c.Units[i]
		u.Title, u.Goal, u.ReviewTask = strings.TrimSpace(u.Title), strings.TrimSpace(u.Goal), strings.TrimSpace(u.ReviewTask)
		if !validStudyTitle(u.Title) || titles[u.Title] || len(u.Goal) == 0 || len(u.Goal) > 600 ||
			len(u.ReviewTask) == 0 || len(u.ReviewTask) > 600 {
			return errors.New(i18n.Text("Units need distinct titles, concrete goals and review content.", "学习方案需要不同的单元标题、具体目标和复习内容。"))
		}
		if len(u.Steps) > 0 && (len(u.Steps) < 2 || len(u.Steps) > 5) {
			return errors.New(i18n.Text("Each study unit needs 2 to 5 teaching steps.", "每个学习单元需要 2 至 5 个教学步骤。"))
		}
		steps := make(map[string]bool, len(u.Steps))
		for index, step := range u.Steps {
			step = strings.TrimSpace(step)
			if step == "" || len(step) > 450 || steps[step] {
				return errors.New(i18n.Text("Teaching steps must be specific and non-repeating.", "教学步骤需要具体且互不重复。"))
			}
			u.Steps[index] = step
			steps[step] = true
		}
		titles[u.Title] = true
		// Explicit dates survive confirmation, including manual weekday exceptions.
		if u.Date != "" {
			date, e := time.Parse(time.DateOnly, u.Date)
			if e != nil || u.Date < c.StartDate {
				return errors.New(i18n.Text("Check the task dates; tasks cannot precede the plan start date.", "请检查任务日期，任务不能早于计划开始日。"))
			}
			if !date.Equal(cursor) {
				count = 0
			}
			cursor = date
		} else {
			for !slices.Contains(c.Weekdays, int(cursor.Weekday())) {
				cursor = cursor.AddDate(0, 0, 1)
			}
			u.Date = cursor.Format(time.DateOnly)
		}
		count++
		if count >= max(1, c.UnitsPerDay) {
			cursor = cursor.AddDate(0, 0, 1)
			count = 0
		}
	}
	return nil
}

func validStudyTitle(title string) bool {
	return title != "" && utf8.RuneCountInString(title) <= 60 && !strings.ContainsAny(title, "\r\n#*_\x60<>")
}

var studyOperationID = regexp.MustCompile(`^[a-f0-9-]{36}$`)

func (s *Server) handleConfirmStudyCourse(w http.ResponseWriter, r *http.Request) {
	var in struct {
		OperationID string      `json:"operationId"`
		TimeZone    string      `json:"timeZone"`
		FolderID    string      `json:"folderId"`
		Course      studyCourse `json:"course"`
	}
	if err := httpx.ReadJSON(r, &in); err != nil || !studyOperationID.MatchString(in.OperationID) {
		httpx.Error(w, http.StatusBadRequest, i18n.Text("Provide the study plan to confirm.", "请提供待确认的学习方案。"))
		return
	}
	now := time.Now().In(studyLocation(in.TimeZone))
	if err := in.Course.prepare(now); err != nil {
		httpx.Error(w, http.StatusBadRequest, err.Error())
		return
	}
	payload, _ := json.Marshal(in.Course)
	if in.FolderID != "" {
		// Bind the confirmation to the selected directory even if its title changes.
		payload, _ = json.Marshal(struct {
			Course studyCourse
			Folder string
		}{in.Course, in.FolderID})
	}
	digest := sha256.Sum256(payload)
	slug := "study-" + in.OperationID
	result := map[string]any{"slug": slug, "title": in.Course.Title, "planned": len(in.Course.Units)}
	s.projectTreeMu.Lock()
	defer s.projectTreeMu.Unlock()
	exists, err := projects.ProjectExists(slug)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, i18n.Text("Could not verify the study topic right now.", "暂时无法核对学习主题。"))
		return
	}
	if exists {
		root, err := projects.ProjectRootForSlug(slug)
		if err != nil {
			httpx.Error(w, http.StatusInternalServerError, i18n.Text("Could not open the study topic right now.", "暂时无法打开学习主题。"))
			return
		}
		manifest, _, _, err := projects.ReadMapVersion(root, "confirmed")
		if err != nil || manifest.JobID != fmt.Sprintf("%x", digest[:]) {
			httpx.Error(w, http.StatusConflict, i18n.Text("This confirmation was already used for another study plan.", "这份确认记录已用于另一份学习方案。"))
			return
		}
		if !reserveStudyFolder(w, in.FolderID, slug) {
			return
		}
		s.cache.Invalidate(slug)
		httpx.WriteJSON(w, http.StatusOK, result)
		return
	}
	if !reserveStudyFolder(w, in.FolderID, slug) {
		return
	}
	if err := publishStudyCourse(slug, in.Course, fmt.Sprintf("%x", digest[:]), now); err != nil {
		log.Printf("publish study course %s: %v", slug, err)
		if store, openErr := projects.NewFolderStore(); openErr == nil && in.FolderID != "" {
			if _, syncErr := s.syncDisciplineMapFolders(store); syncErr != nil {
				log.Printf("clear stale study folder reservation: %v", syncErr)
			}
		}
		httpx.Error(w, http.StatusInternalServerError, i18n.Text("The study topic and calendar could not be saved; please retry.", "学习主题和日历未能保存，请重试。"))
		return
	}
	s.cache.Invalidate(slug)
	httpx.WriteJSON(w, http.StatusCreated, result)
}

func publishStudyCourse(slug string, course studyCourse, digest string, now time.Time) error {
	catalog := projects.Catalog{SchemaVersion: 1, UpdatedAt: now.UTC().Format(time.RFC3339)}
	var overview strings.Builder
	fmt.Fprintf(&overview, "# %s\n\n## 课程内容\n\n### 学习单元\n", course.Title)
	for i, unit := range course.Units {
		topic := projects.Topic{
			ID: fmt.Sprintf("unit-%d", i+1), Title: unit.Title, ChapterTitle: "学习单元",
			Goal: unit.Goal, TeachingOutline: studyUnitOutline(unit),
			InScope: studyUnitScope(unit), OwnedConcepts: []string{unit.Title},
		}
		fmt.Fprintf(&overview, "\n#### %s\n\n%s\n", unit.Title, strings.Join(strings.Fields(unit.Goal), " "))
		catalog.Topics = append(catalog.Topics, topic)
	}
	if err := projects.ValidateCatalog(&catalog); err != nil {
		return err
	}
	if err := projects.ValidateAgainstOverview(catalog, overview.String()); err != nil {
		return err
	}
	topics, err := json.Marshal(catalog)
	if err != nil {
		return err
	}
	if err := projects.EnsureProjectsRoot(); err != nil {
		return err
	}
	parent := projects.ProjectsRoot()
	stage, err := os.MkdirTemp(parent, ".study-course-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(stage)
	if err := projects.StageDisciplineProject(stage, slug, course.Title); err != nil {
		return err
	}
	plan := projects.LearningPlan{SchemaVersion: 1, UpdatedAt: catalog.UpdatedAt}
	for index, topic := range catalog.Topics {
		plan.Items = append(plan.Items, projects.LearningTask{
			ID: topic.ID, TopicID: topic.ID, TopicTitle: topic.Title, Status: "planned",
			AddedAt: catalog.UpdatedAt, ScheduledDate: course.Units[index].Date,
			Goal: topic.Goal, Steps: course.Units[index].Steps, ReviewTask: course.Units[index].ReviewTask,
		})
	}
	raw, err := json.MarshalIndent(plan, "", "  ")
	if err != nil {
		return err
	}
	if err := filesystem.AtomicWriteFile(filepath.Join(stage, "learning-plan.json"), raw, 0600); err != nil {
		return err
	}
	if err := projects.PublishCourseMap(stage, "", "confirmed", digest, "structured", []byte(overview.String()), topics, nil); err != nil {
		return err
	}
	return filesystem.PublishDirectory(stage, filepath.Join(parent, slug))
}

func (s *Server) handleStudyCalendar(w http.ResponseWriter, r *http.Request) {
	now := time.Now().In(studyLocation(r.URL.Query().Get("timeZone")))
	items, err := s.studyCalendar(now)
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, i18n.Text("Could not read the study calendar right now.", "暂时无法读取学习日历。"))
		return
	}
	httpx.WriteJSON(w, http.StatusOK, map[string]any{"today": now.Format(time.DateOnly), "items": items})
}

var reviewResultsLock sync.Mutex

func readReviewResults() (map[string]string, error) {
	results := make(map[string]string)
	raw, err := os.ReadFile(filepath.Join(filesystem.WORKSPACE, "learning-review-results.json"))
	if errors.Is(err, os.ErrNotExist) {
		return results, nil
	}
	if err != nil {
		return nil, err
	}
	return results, json.Unmarshal(raw, &results)
}

func saveCompletedReview(event studyEvent, when time.Time, assisted bool) error {
	reviewResultsLock.Lock()
	defer reviewResultsLock.Unlock()
	results, err := readReviewResults()
	if err != nil {
		return err
	}
	if results[event.ID] != "" {
		return nil
	}
	results[event.ID] = when.Format(time.DateOnly)
	if assisted {
		results[event.ID+"/assisted"] = "true"
	}
	raw, err := json.Marshal(results)
	if err != nil {
		return err
	}
	return filesystem.AtomicWriteFile(filepath.Join(filesystem.WORKSPACE, "learning-review-results.json"), raw, 0600)
}

func (s *Server) studyCalendar(now time.Time) ([]studyEvent, error) {
	all, err := projects.IndexAll()
	if err != nil {
		return nil, err
	}
	results, err := readReviewResults()
	if err != nil {
		return nil, err
	}
	completions := map[string]time.Time{}
	lessons := map[string]studyEvent{}
	concepts := map[string][]string{}
	for _, p := range all {
		if p.ProjectType != projects.ProjectTypeSystemLearning {
			continue
		}
		source, err := projects.CourseSource(p.Slug)
		if err != nil || source.BindingStatus == "unresolved" {
			continue
		}
		summaries, err := teacher.TeachingSummaries(p.Slug)
		if err != nil {
			continue
		}
		key := source.MapID + "/" + source.MapVersionID + "/" + source.TopicID
		if source.MapID == "" {
			key = "lesson/" + p.ID
		}
		for _, summary := range summaries {
			if summary.Status == "revoked" || summary.Status == "superseded" || summary.CreatedAt.IsZero() {
				continue
			}
			if completions[key].IsZero() || summary.CreatedAt.Before(completions[key]) {
				completions[key] = summary.CreatedAt
				lessons[key] = studyEvent{ID: key, Title: p.Title, Slug: p.Slug, TopicID: source.TopicID}
			}
			for _, concept := range summary.Concepts {
				if !slices.Contains(concepts[key], concept) {
					concepts[key] = append(concepts[key], concept)
				}
			}
		}
	}
	items := []studyEvent{}
	for _, p := range all {
		if p.ProjectType != projects.ProjectTypeDisciplineMap {
			continue
		}
		root, err := projects.ProjectRootForSlug(p.Slug)
		if err != nil {
			continue
		}
		plan, err := projects.ReadLearningPlan(filepath.Join(root, "learning-plan.json"))
		if err != nil {
			return nil, err
		}
		if len(plan.Items) == 0 {
			continue
		}
		projection, err := generation.ReadMap(p.Slug, "")
		if err != nil {
			continue
		}
		for _, unit := range plan.Items {
			key := p.ID + "/" + projection.MapVersionID + "/" + unit.TopicID
			completed := completions[key]
			delete(lessons, key)
			if completed.IsZero() {
				completed, _ = time.Parse(time.RFC3339Nano, unit.CompletedAt)
			}
			event := studyEvent{ID: key + "/" + unit.ID, Kind: "study", Date: unit.ScheduledDate,
				Title: unit.TopicTitle, Detail: unit.Goal, Course: p.Title, Slug: p.Slug,
				TopicID: unit.TopicID, TaskID: unit.ID, Completed: !completed.IsZero()}
			if event.Date != "" {
				items = append(items, event)
			}
			if completed.IsZero() {
				continue
			}
			task := unit.ReviewTask
			if task == "" {
				task = "先回忆「" + unit.TopicTitle + "」的关键判断，再用一个新场景解释它。"
			}
			if len(concepts[key]) > 0 {
				task += "\n课堂要点：" + strings.Join(concepts[key], "、")
			}
			items = append(items, spacedReviews(event, task, completed.In(now.Location()), now, results)...)
		}
	}
	// Completed classrooms without a calendar plan still participate once
	// their summary identifies concrete material to review.
	for key, lesson := range lessons {
		if len(concepts[key]) == 0 {
			continue
		}
		task := "结合课堂要点解释或举例：" + strings.Join(concepts[key], "、")
		items = append(items, spacedReviews(lesson, task, completions[key].In(now.Location()), now, results)...)
	}
	sort.SliceStable(items, func(i, j int) bool {
		if items[i].Date != items[j].Date {
			return items[i].Date < items[j].Date
		}
		if items[i].Kind != items[j].Kind {
			return items[i].Kind == "study"
		}
		return items[i].Slug < items[j].Slug
	})
	return items, nil
}

func (s *Server) handleOpenStudyUnit(w http.ResponseWriter, r *http.Request) {
	s.projectTreeMu.Lock()
	defer s.projectTreeMu.Unlock()
	source := learningScopeSourceRequest{
		Type: projects.SourceDisciplineMap, MapSlug: r.PathValue("id"), TopicID: r.PathValue("topicId"),
	}
	scope, err := resolveMapLearningScope(source)
	if err != nil {
		httpx.Error(w, http.StatusNotFound, i18n.Text("The study unit was not found.", "找不到这个学习单元。"))
		return
	}
	all, err := projects.IndexAll()
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, i18n.Text("Could not open the classroom right now.", "暂时无法打开课堂。"))
		return
	}
	for _, p := range all {
		if p.ProjectType != projects.ProjectTypeSystemLearning {
			continue
		}
		if existing, e := projects.CourseSource(p.Slug); e == nil &&
			existing.MapID == scope.Source.MapID && existing.MapVersionID == scope.Source.MapVersionID &&
			existing.TopicID == scope.Source.TopicID && existing.BindingStatus != "unresolved" {
			s.finishStudyLesson(w, source.MapSlug, p.Slug, http.StatusOK)
			return
		}
	}
	key := sha256.Sum256([]byte(scope.Source.MapID + "/" + scope.Source.MapVersionID + "/" + scope.Source.TopicID))
	slug := fmt.Sprintf("lesson-%x", key[:12])
	_, err = s.projectOperations().Create(slug, scope.Title, projects.ProjectInput{
		ProjectType: projects.ProjectTypeSystemLearning, LearningScope: &scope,
	})
	if err != nil {
		httpx.Error(w, http.StatusInternalServerError, i18n.Text("Could not open the classroom right now.", "暂时无法打开课堂。"))
		return
	}
	s.cache.Invalidate(slug)
	s.finishStudyLesson(w, source.MapSlug, slug, http.StatusCreated)
}

// Called under projectTreeMu. Preserve manual moves and repair interrupted creation.
func (s *Server) finishStudyLesson(w http.ResponseWriter, course, lesson string, status int) {
	store, err := projects.NewFolderStore()
	if err == nil {
		layout, e := s.syncDisciplineMapFolders(store)
		err = e
		if err == nil {
			target := -1
			for i, f := range layout.Folders {
				for _, slug := range f.SlugOrder {
					if slug == lesson {
						httpx.WriteJSON(w, status, map[string]string{"slug": lesson, "folderId": f.ID})
						return
					}
				}
				if f.MapProjectSlug == course {
					target = i
				}
			}
			if target >= 0 {
				folder := &layout.Folders[target]
				folder.SlugOrder = append(folder.SlugOrder, lesson)
				if _, err = store.Replace(layout); err == nil {
					httpx.WriteJSON(w, status, map[string]string{"slug": lesson, "folderId": folder.ID})
					return
				}
			}
		}
	}
	httpx.Error(w, http.StatusInternalServerError, i18n.Text("The classroom was created but the topic folder could not be synced; please retry.", "课堂已创建，暂时无法同步专题文件夹，请重试。"))
}

func studyUnitScope(unit studyUnit) []string {
	if len(unit.Steps) == 0 {
		return []string{unit.Goal}
	}
	return unit.Steps
}

func studyUnitOutline(unit studyUnit) string {
	if len(unit.Steps) == 0 {
		return unit.Goal
	}
	return "开场先概述本单元的主题、范围和各步骤的关系，说明它在课程中的位置，再按以下步骤逐项讲解。例子用于说明相关概念。进度只计算已实际讲解的步骤。教学步骤：" +
		strings.Join(unit.Steps, "；") + "。检验与复习任务：" + unit.ReviewTask
}

// Keep legacy calendar IDs. Later intervals grow after independent retrieval
// and restart at one day when the learner needed help.
func spacedReviews(unit studyEvent, task string, learned, now time.Time, results map[string]string) []studyEvent {
	var reviews []studyEvent
	due, gap := learned.AddDate(0, 0, 1), 1
	for round := 1; ; round++ {
		suffix := fmt.Sprintf("round-%d", round)
		if round <= 3 {
			suffix = []string{"1", "3", "7"}[round-1]
		}
		item := unit
		item.ID = unit.ID + "/review/" + suffix
		item.Kind, item.Detail = "review", task
		item.Date = due.Format(time.DateOnly)
		done, err := time.ParseInLocation(time.DateOnly, results[item.ID], learned.Location())
		item.Completed = err == nil
		if item.Completed {
			item.Date = results[item.ID]
			due = done
		}
		if !item.Completed && due.Before(now) {
			due = now
		}
		reviews = append(reviews, item)
		if !item.Completed && round >= 3 {
			break
		}
		if results[item.ID+"/assisted"] == "true" {
			gap = 1
		} else {
			gap *= 2
		}
		due = due.AddDate(0, 0, gap)
	}
	return reviews
}
