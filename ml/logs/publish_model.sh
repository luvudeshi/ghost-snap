#!/bin/zsh
# Usage: logs/publish_model.sh <model-name>  -> eval report, ONNX, web plays, copy into web/public
set -e
cd /Users/luvudeshi/Downloads/aqx/ml
N=$1
uv run python -m ghostsnap.eval.report --name $N --samples-plays 300 2>&1 | grep -v -i warn | tail -25
uv run python -m ghostsnap.export_onnx --name $N --fixture-weeks 17 2>&1 | grep -E "err|sizes"
uv run python -m ghostsnap.build_web_data --name $N --n 100 --samples 16 2>&1 | grep -v -i warn | tail -2
W=../web/public
rm -f $W/data/plays/*.json
cp artifacts/web/plays/*.json $W/data/plays/
cp artifacts/web/models/*.onnx $W/models/
cp artifacts/report_$N.json $W/models/report.json
cp artifacts/outcome_report.json artifacts/cog_report.json artifacts/cog_leaderboard.json $W/models/
echo PUBLISHED $N
