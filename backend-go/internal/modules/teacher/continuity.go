package teacher

import (
	ai "github.com/xmz14/lll/backend-go/internal/modules/ai"
	"github.com/xmz14/lll/backend-go/internal/modules/projects"
	"github.com/xmz14/lll/backend-go/internal/modules/teacher/internal/continuity"
)

type SummaryService = continuity.Service
type TeachingSummary = continuity.Summary

func NewSummaryService(g ai.Gateway) *SummaryService { return continuity.New(g) }

var TeachingSummaries = continuity.List
var RevokeTeachingSummary = continuity.Revoke

// ObserveCourseTurn records the first new learning turn or seals the current session.
func ObserveCourseTurn(s *SummaryService, slug string, info ResponseInfo, turn SequencedMessage, intent string) error {
	if intent != "continue" && intent != "finish" {
		return nil
	}
	learner := turn.Message
	if learner.Role != "learner" || learner.Status != "completed" || learner.ID != info.TriggeringLearnerMessageID || info.Superseded {
		return nil
	}
	source, err := projects.CourseSource(slug)
	if err != nil || source.Type != projects.SourceDisciplineMap || source.MapID == "" || source.BindingStatus == "unresolved" {
		return nil
	}
	if intent == "continue" {
		return continuity.Begin(slug, turn.Seq)
	}
	conversation, err := NewConversation(slug)
	if err != nil {
		return err
	}
	messages, err := conversation.SequencedMessages()
	if err != nil {
		return err
	}
	hasLearning, hasTeaching := false, false
	for _, item := range messages {
		if item.Message.ID == learner.ID {
			if !hasLearning || !hasTeaching {
				return nil
			}
			if _, err := continuity.Confirm(slug, learner.ID, info.TeacherMessageID, item.Seq); err != nil {
				return err
			}
			s.Notify(slug)
			return nil
		}
		if item.Message.OperationID == "teacher-welcome-v1" || item.Message.Status != "completed" {
			continue
		}
		if item.Message.Role == "learner" {
			hasLearning = true
		}
		if hasLearning && item.Message.Role == "teacher" {
			hasTeaching = true
		}
	}
	return nil
}
