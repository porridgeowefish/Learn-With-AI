package speech

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"time"
)

// Local builds can link the absolute paths of an existing interpreter and snapshot.
// Runtime overrides can point to an existing installation without rebuilding.
var localASRPython, localASRModel string

//go:embed faster_whisper.py
var localVoiceScript string

func localVoiceSetupHint() string {
	return i18n.Text("Local Faster Whisper is unavailable; check the configured Python and model files.", "本机 Faster Whisper 不可用，请检查配置的 Python 和模型文件。")
}

func ProbeVoice(ctx context.Context) Capability {
	settings, err := VoiceConfiguration()
	if err != nil {
		return Capability{Platform: runtime.GOOS, SetupHint: localVoiceSetupHint()}
	}
	python, model := settings.Python, settings.Model
	if settings.Engine == SystemEngine {
		return Probe(ctx)
	}
	if !localVoiceFilesAvailable(python, model) {
		return Capability{Platform: runtime.GOOS, SetupHint: localVoiceSetupHint()}
	}
	return Capability{
		Platform:  runtime.GOOS,
		Available: true,
		Languages: []string{"zh-CN", "en-US"},
		SetupHint: i18n.Text("Local recording uses Faster Whisper to transcribe Chinese and English.", "本机录音使用 Faster Whisper 转写中文和英文。"),
	}
}

func RecognizeVoice(ctx context.Context, language string, wave []byte) (string, error) {
	settings, err := VoiceConfiguration()
	if err != nil {
		return "", errors.New(localVoiceSetupHint())
	}
	python, model := settings.Python, settings.Model
	if settings.Engine == SystemEngine {
		return Recognize(ctx, language, wave)
	}
	if err := ValidateWave(wave); err != nil {
		return "", err
	}
	if silentWave(wave) {
		return "", nil
	}
	if !localVoiceFilesAvailable(python, model) {
		return "", errors.New(localVoiceSetupHint())
	}
	ctx, cancel := context.WithTimeout(ctx, 90*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, python, "-I", "-B", "-c", localVoiceScript, model, language)
	prepareVoiceCommand(cmd)
	cmd.Stdin = bytes.NewReader(wave)
	output, err := cmd.Output()
	if ctx.Err() != nil {
		return "", errors.New(i18n.Text("Speech parsing timed out or was cancelled; retry.", "语音解析超时或已取消，请重试"))
	}
	if err != nil {
		return "", errors.New(i18n.Text("Local Faster Whisper transcription failed; check the Python environment and model files.", "本机 Faster Whisper 转写失败，请检查 Python 环境和模型文件。"))
	}
	var transcript string
	if err := json.Unmarshal(output, &transcript); err != nil {
		return "", errors.New(i18n.Text("The transcription format returned by local Faster Whisper is invalid; retry.", "本机 Faster Whisper 返回的转写格式无效，请重试。"))
	}
	return transcript, nil
}

func localVoiceFilesAvailable(python, model string) bool {
	if !filepath.IsAbs(python) || !filepath.IsAbs(model) {
		return false
	}
	// A local tokenizer is required so the decoder never fetches one by name.
	for _, required := range []string{
		python,
		filepath.Join(model, "model.bin"),
		filepath.Join(model, "config.json"),
		filepath.Join(model, "tokenizer.json"),
	} {
		info, err := os.Stat(required)
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
			return false
		}
	}
	return true
}
