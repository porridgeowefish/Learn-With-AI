//go:build !windows

package speech

import "os/exec"

func prepareVoiceCommand(*exec.Cmd) {}
