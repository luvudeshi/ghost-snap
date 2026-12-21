#!/bin/zsh
# Overnight training queue: out-of-fold models for COG, then full-season models for Kaggle.
cd /Users/luvudeshi/Downloads/aqx/ml
while pgrep -f "ghostsnap.train --name main" >/dev/null; do sleep 30; done
run() { uv run python -m ghostsnap.train "$@" > logs/$2.log 2>&1 }
run --name oof_a --train-weeks 7-18 --val-weeks 1-6 --epochs 60 --save-last &
run --name oof_b --train-weeks 1-6,13-18 --val-weeks 7-12 --epochs 60 --save-last &
wait
run --name oof_c --train-weeks 1-12 --val-weeks 13-18 --epochs 60 --save-last &
run --name full_s0 --train-weeks 1-18 --val-weeks 17-18 --epochs 80 --save-last --seed 0 &
wait
run --name full_s1 --train-weeks 1-18 --val-weeks 17-18 --epochs 80 --save-last --seed 1
echo QUEUE_DONE
