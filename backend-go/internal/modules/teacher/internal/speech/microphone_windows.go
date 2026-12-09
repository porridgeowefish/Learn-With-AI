package speech

import (
	"os/exec"
	"syscall"
)

func prepareVoiceCommand(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
}
