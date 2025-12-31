#!/bin/bash
# Bash script: Run all tests sequentially with timeout and collect results
# Usage: ./scripts/test_all_timeout.sh [timeout_seconds]

TIMEOUT_SEC=${1:-10}
RESULTS=()
SUCCESS=0
FAILED=0
TIMEOUT_COUNT=0

echo "Running tests with ${TIMEOUT_SEC}s timeout..."
echo ""

for f in tests/successes/*.ja; do
    filename=$(basename "$f")
    printf "Running: %s ... " "$filename"
    
    # Run with timeout
    output=$(timeout "${TIMEOUT_SEC}s" node --enable-source-maps dist/index.js "$f" 2>&1)
    exit_code=$?
    
    if [ $exit_code -eq 0 ]; then
        echo -e "\033[32m✓ SUCCESS\033[0m"
        ((SUCCESS++))
        RESULTS+=("$filename:SUCCESS")
    elif [ $exit_code -eq 124 ]; then
        echo -e "\033[33m⏱ TIMEOUT (>${TIMEOUT_SEC}s)\033[0m"
        ((TIMEOUT_COUNT++))
        RESULTS+=("$filename:TIMEOUT")
    else
        echo -e "\033[31m✗ FAILED (exit code: $exit_code)\033[0m"
        echo "    Error: $output" | head -5
        ((FAILED++))
        RESULTS+=("$filename:FAILED:$exit_code")
    fi
done

# Print summary
echo ""
echo "=================================================="
echo "=== SUMMARY ==="
echo "=================================================="
echo ""
TOTAL=$((SUCCESS + FAILED + TIMEOUT_COUNT))
echo "Total:   $TOTAL"
echo -e "\033[32mSUCCESS: $SUCCESS\033[0m"
echo -e "\033[31mFAILED:  $FAILED\033[0m"
echo -e "\033[33mTIMEOUT: $TIMEOUT_COUNT\033[0m"
echo ""

# List failed/timeout tests
if [ $FAILED -gt 0 ] || [ $TIMEOUT_COUNT -gt 0 ]; then
    echo "Failed/Timeout Tests:"
    for r in "${RESULTS[@]}"; do
        if [[ "$r" != *":SUCCESS" ]]; then
            echo "  - $r"
        fi
    done
    echo ""
    exit 1
else
    exit 0
fi
