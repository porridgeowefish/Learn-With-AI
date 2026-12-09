//go:build !windows

package parser

import "os/exec"

func prepareOfficeCommand(*exec.Cmd) {}
