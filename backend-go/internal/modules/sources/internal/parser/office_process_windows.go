package parser

import (
	"os/exec"
	"syscall"
)

func prepareOfficeCommand(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
}
