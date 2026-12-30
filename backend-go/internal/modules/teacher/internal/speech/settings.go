package speech

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/xmz14/lll/backend-go/internal/platform/i18n"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/xmz14/lll/backend-go/internal/platform/filesystem"
)

const (
	SystemEngine  = "system"
	WhisperEngine = "faster-whisper"
)

type VoiceSettings struct {
	Engine string `json:"engine"`
	Python string `json:"python"`
	Model  string `json:"model"`
}

func voiceSettingsPath() (string, error) {
	// A transferred workspace must never be able to select an executable.
	if filesystem.TestScratchWorkspace != "" {
		return filepath.Join(filesystem.TestScratchWorkspace, "speech.json"), nil
	}
	if testing.Testing() {
		return "", errors.New("isolated speech settings directory required")
	}
	dir, err := filesystem.ControlDir()
	return filepath.Join(dir, "speech.json"), err
}

func VoiceConfiguration() (VoiceSettings, error) {
	path, err := voiceSettingsPath()
	if err != nil {
		return VoiceSettings{}, err
	}
	raw, err := os.ReadFile(path)
	if err == nil {
		var settings VoiceSettings
		if len(raw) > 64<<10 || json.Unmarshal(raw, &settings) != nil ||
			(settings.Engine != SystemEngine && settings.Engine != WhisperEngine) {
			return VoiceSettings{}, errors.New("invalid local speech settings")
		}
		return settings, nil
	}
	if !errors.Is(err, os.ErrNotExist) {
		return VoiceSettings{}, err
	}
	python, model := os.Getenv("LLL_ASR_PYTHON"), os.Getenv("LLL_ASR_MODEL")
	if python == "" && model == "" {
		python, model = localASRPython, localASRModel
	}
	if python != "" || model != "" {
		return VoiceSettings{Engine: WhisperEngine, Python: python, Model: model}, nil
	}
	return VoiceSettings{Engine: SystemEngine}, nil
}

func SaveVoiceConfiguration(ctx context.Context, settings VoiceSettings) (VoiceSettings, error) {
	switch settings.Engine {
	case SystemEngine:
		settings.Python, settings.Model = "", ""
	case WhisperEngine:
		settings.Python = strings.TrimSpace(settings.Python)
		settings.Model = strings.TrimSpace(settings.Model)
		if !localVoiceFilesAvailable(settings.Python, settings.Model) {
			return VoiceSettings{}, errors.New(i18n.Text("Enter the absolute path of a working Python executable and a complete model directory.", "请输入可用的 Python 可执行文件和完整模型目录的绝对路径。"))
		}
		ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
		defer cancel()
		cmd := exec.CommandContext(ctx, settings.Python, "-I", "-B", "-c", localVoiceScript, settings.Model, "--check")
		prepareVoiceCommand(cmd)
		if err := cmd.Run(); err != nil {
			return VoiceSettings{}, errors.New(i18n.Text("Failed to load Faster Whisper; check that the selected Python has it installed and the model is complete.", "未能加载 Faster Whisper。请检查所选 Python 是否已安装 Faster Whisper，以及模型是否完整。"))
		}
	default:
		return VoiceSettings{}, errors.New(i18n.Text("Choose a local speech engine.", "请选择本机语音引擎。"))
	}
	if err := ctx.Err(); err != nil {
		return VoiceSettings{}, err
	}
	path, err := voiceSettingsPath()
	if err != nil {
		return VoiceSettings{}, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return VoiceSettings{}, err
	}
	if err := filesystem.StoreJSON(path, settings); err != nil {
		return VoiceSettings{}, err
	}
	return settings, nil
}
