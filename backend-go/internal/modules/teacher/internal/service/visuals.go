package teacherservice

import (
	"context"
	"encoding/json"
	"slices"
	"strings"

	"github.com/xmz14/lll/backend-go/internal/modules/ai"
	"github.com/xmz14/lll/backend-go/internal/modules/teacher/internal/visuals"
)

var searchFigures = visuals.Search
var searchManufacturing = visuals.SearchManufacturing

var visualKinds = []string{"diagram", "molecule", "manufacturing", "ecmwf", "cma", "noaa", "nasa", "bioimage", "photo", "institution"}
var visualTool = ai.Tool{Name: "find_learning_visual", Description: promptText("tools/visual/description"), Schema: map[string]any{
	"type": "object", "additionalProperties": false,
	"properties": map[string]any{"kind": map[string]any{"type": "string", "enum": visualKinds}, "query": map[string]any{"type": "string", "maxLength": 1800}},
	"required":   []string{"kind", "query"},
}}

var visualInstructions = promptText("tools/visual/instructions")

func executeVisualTool(ctx context.Context, args map[string]any, room int) (string, string) {
	kind, _ := args["kind"].(string)
	query, _ := args["query"].(string)
	limit := 120
	if kind == "institution" {
		limit = 1800
	}
	if len(args) != 2 || !slices.Contains(visualKinds, kind) || strings.TrimSpace(query) == "" || len([]rune(query)) > limit {
		return "", "invalid_arguments"
	}
	if kind == "manufacturing" {
		return executeManufacturingVisual(ctx, query, room)
	}
	search := searchFigures
	if kind != "diagram" && kind != "molecule" {
		search = visuals.Institutional
	}
	figures, err := search(ctx, kind, query)
	if err != nil {
		return "", "visuals_unavailable"
	}
	if figures == nil {
		figures = []visuals.Figure{}
	}
	for {
		raw, _ := json.Marshal(map[string]any{"figures": figures})
		if ai.EstimateTextTokens(string(raw)) <= min(2200, room) {
			return string(raw), ""
		}
		if len(figures) == 0 {
			return "", "budget_exhausted"
		}
		figures = figures[:len(figures)-1]
	}
}

func executeManufacturingVisual(ctx context.Context, query string, room int) (string, string) {
	result, err := searchManufacturing(ctx, query)
	if err != nil {
		return "", "visuals_unavailable"
	}
	// Every slice belongs to this invocation, including when the search seam or
	// a future provider returns cached groups. Budget reduction must be local.
	result.Groups = append([]visuals.FigureGroup(nil), result.Groups...)
	result.Gaps = append([]visuals.FigureGap(nil), result.Gaps...)
	for i := range result.Groups {
		result.Groups[i].Figures = append([]visuals.Figure(nil), result.Groups[i].Figures...)
	}
	trimmed := false
	for {
		raw, _ := json.Marshal(result)
		if ai.EstimateTextTokens(string(raw)) <= min(4000, room) {
			return string(raw), ""
		}
		if !trimmed {
			result.Gaps = append(result.Gaps, visuals.FigureGap{Stage: "budget", Reason: "部分图示或导读因本轮上下文预算省略。"})
			trimmed = true
		}
		removed := false
		for i := len(result.Groups) - 1; i >= 0; i-- {
			if n := len(result.Groups[i].Figures); n > 0 {
				result.Groups[i].Figures = result.Groups[i].Figures[:n-1]
				removed = true
				break
			}
		}
		if removed {
			continue
		}
		if len(result.Groups) > 0 {
			result.Groups = result.Groups[:len(result.Groups)-1]
			continue
		}
		return "", "budget_exhausted"
	}
}
