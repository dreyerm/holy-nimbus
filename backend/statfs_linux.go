package main

import (
	"syscall"
)

type syscallStatfs = syscall.Statfs_t

func getStatfs(path string, stat *syscall.Statfs_t) error {
	return syscall.Statfs(path, stat)
}
