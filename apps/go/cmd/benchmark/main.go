package main

import (
	"log"
	"os"
	"strconv"

	"rabbitlab/workers/internal/messaging"
)

func main() {
	count, err := strconv.Atoi(os.Getenv("LAB_BENCH_COUNT"))
	if err != nil || count <= 100 || count > 100000 {
		log.Fatal("invalid benchmark count")
	}
	if err = messaging.Benchmark(count); err != nil {
		log.Fatal("benchmark stopped")
	}
}
