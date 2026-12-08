#!/bin/bash
set -e

BASE_URL="http://localhost:3000"

echo "=== 1. TEST DISALLOWED EXECUTABLE / FILE-TYPE REJECTION ==="
DISALLOWED_PAYLOAD=$(cat << 'PAYLOAD'
{
  "category": "cyberbullying",
  "severity": "medium",
  "description": "Test cyberbullying incident",
  "evidenceFiles": [
    {
      "name": "malicious_tool.exe",
      "type": "application/x-msdownload",
      "dataUrl": "data:application/x-msdownload;base64,TVqQAAMAAAAEAAAA//8AALgAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAAA4fug4AtAnNIbgBTM0hVGhpcyBwcm9ncmFtIGNhbm5vdCBiZSBydW4gaW4gRE9TIG1vZGUuDQ0KJAAAAAAAAABQRQAATAEDAAAAAAAAAAAA"
    }
  ]
}
PAYLOAD
)

RES_EXE=$(curl -s -X POST "$BASE_URL/api/incidents" -H "Content-Type: application/json" -d "$DISALLOWED_PAYLOAD")
echo "Executable Upload Result: $RES_EXE"

echo ""
echo "=== 2. TEST DOUBLE EXTENSION TRICK REJECTION ==="
SPOOF_PAYLOAD=$(cat << 'PAYLOAD'
{
  "category": "cyberbullying",
  "severity": "medium",
  "description": "Test cyberbullying incident",
  "evidenceFiles": [
    {
      "name": "innocent_screenshot.png.bat",
      "type": "image/png",
      "dataUrl": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    }
  ]
}
PAYLOAD
)

RES_SPOOF=$(curl -s -X POST "$BASE_URL/api/incidents" -H "Content-Type: application/json" -d "$SPOOF_PAYLOAD")
echo "Double Extension Result: $RES_SPOOF"

echo ""
echo "=== 3. TEST MALWARE SIGNATURE (EICAR) DETECTION ==="
EICAR_B64=$(echo -n 'X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*' | base64 -w 0)
EICAR_PAYLOAD=$(cat << PAYLOAD
{
  "category": "cyberbullying",
  "severity": "medium",
  "description": "Test cyberbullying incident",
  "evidenceFiles": [
    {
      "name": "eicar_test.txt",
      "type": "text/plain",
      "dataUrl": "data:text/plain;base64,$EICAR_B64"
    }
  ]
}
PAYLOAD
)

RES_EICAR=$(curl -s -X POST "$BASE_URL/api/incidents" -H "Content-Type: application/json" -d "$EICAR_PAYLOAD")
echo "EICAR Test Result: $RES_EICAR"

echo ""
echo "=== 4. TEST CLEAN VALID EVIDENCE UPLOAD & INTEGRITY HASHING ==="
CLEAN_PNG="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
CLEAN_PAYLOAD=$(cat << PAYLOAD
{
  "category": "cyberbullying",
  "severity": "medium",
  "description": "Legitimate cyberbullying report with screenshot evidence",
  "pin": "123456",
  "evidenceFiles": [
    {
      "name": "chat_screenshot_evidence.png",
      "type": "image/png",
      "dataUrl": "data:image/png;base64,$CLEAN_PNG"
    }
  ]
}
PAYLOAD
)

RES_CLEAN=$(curl -s -X POST "$BASE_URL/api/incidents" -H "Content-Type: application/json" -d "$CLEAN_PAYLOAD")
echo "Clean Upload Response: $RES_CLEAN"

TRACKING_CODE=$(echo "$RES_CLEAN" | grep -o '"trackingCode":"[^"]*' | cut -d'"' -f4)
echo "Generated Tracking Code: $TRACKING_CODE"

echo ""
echo "=== 5. TEST ACCESS-CONTROL VALIDATION ON EVIDENCE DOWNLOAD ==="
# Attempt 1: Unauthorized public request (No PIN, No Token) -> Should be 403 Forbidden
STATUS_UNAUTH=$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL/api/incidents/$TRACKING_CODE/evidence/0")
echo "Public Unauthorized Access Status Code (Expected 403): $STATUS_UNAUTH"

# Attempt 2: Authorized student access with valid PIN -> Should be 200 OK
STATUS_AUTH_PIN=$(curl -s -o /dev/null -w "%{http_code}" "$BASE_URL/api/incidents/$TRACKING_CODE/evidence/0?pin=123456")
echo "Authorized Student Access with PIN Status Code (Expected 200): $STATUS_AUTH_PIN"

# Attempt 3: Verify Secure Storage Headers on Evidence Stream
HEADERS=$(curl -s -I "$BASE_URL/api/incidents/$TRACKING_CODE/evidence/0?pin=123456")
echo "Security Headers:"
echo "$HEADERS" | grep -i -E "content-type|content-disposition|x-content-type-options|content-security-policy|cache-control"

rm -f test_file_security.sh
