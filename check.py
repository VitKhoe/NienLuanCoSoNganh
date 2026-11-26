import ssl
import socket
import urllib.request
import urllib.error
import subprocess
import os

HOST = "localhost"
LAN_IP = "192.168.1.19"
PORT = 8089
CERT_PATH = "certs/fullchain.pem"

def print_status(title, ok, detail=""):
    icon = "✅" if ok else "❌"
    print(f"{icon} {title}")
    if detail:
        print(f"   └── {detail}")

print(f"=== KIỂM TRA TỰ ĐỘNG HTTPS & BẢO MẬT ({HOST}:{PORT}) ===\n")

# 1. Kiểm tra file chứng chỉ cục bộ
cert_exists = os.path.exists(CERT_PATH)
print_status("1. Tồn tại file chứng chỉ (certs/fullchain.pem)", cert_exists)

# 2. Kiểm tra Windows đã tin cậy chứng chỉ này chưa
try:
    ps_cmd = 'Get-ChildItem -Path Cert:\\CurrentUser\\Root | Where-Object { $_.Subject -like "*localhost*" } | Select-Object -ExpandProperty Thumbprint'
    res = subprocess.check_output(["powershell", "-Command", ps_cmd], text=True).strip()
    is_trusted = len(res) > 0
    print_status("2. Windows Trusted Root Store", is_trusted, 
                 f"Thumbprint: {res.splitlines()[0]}" if is_trusted else "Chưa cài chứng chỉ vào Windows Root Store!")
except Exception as e:
    print_status("2. Windows Trusted Root Store", False, str(e))

# 3. Kết nối trực tiếp tới Server để đọc thông tin SSL/TLS & SAN
try:
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE

    with socket.create_connection((HOST, PORT), timeout=3) as sock:
        with ctx.wrap_socket(sock, server_hostname=HOST) as ssock:
            cipher = ssock.cipher()
            print_status("3. Kết nối SSL/TLS Handshake", True, f"Giao thức: {cipher[1]} | Mã hóa: {cipher[0]}")
            
            # Lấy thông tin SAN từ file chứng chỉ trên ổ đĩa
            if cert_exists:
                cert_dict = ssl._ssl._test_decode_cert(CERT_PATH)
                sans = [val for _, val in cert_dict.get("subjectAltName", [])]
                has_localhost = "localhost" in sans
                has_lan = LAN_IP in sans
                print_status("4. Trường SAN trong chứng chỉ", has_localhost and has_lan,
                             f"Danh sách SAN hiện tại: {sans}")
except ConnectionRefusedError:
    print_status("3. Kết nối SSL/TLS Handshake", False, f"Server chưa chạy trên cổng {PORT}! Hãy chạy 'node src/server.js' trước.")
    exit()
except Exception as e:
    print_status("3. Kết nối SSL/TLS Handshake", False, str(e))

# 5. Kiểm tra trình duyệt/hệ thống có chấp nhận chứng chỉ không (Strict Verify)
try:
    strict_ctx = ssl.create_default_context() # Mặc định bật verify toàn bộ theo chuẩn trình duyệt
    req = urllib.request.urlopen(f"https://{HOST}:{PORT}", context=strict_ctx, timeout=3)
    print_status("5. Xác thực chuỗi tin cậy (Không còn lỗi Not Secure)", True, f"HTTP Status: {req.status}")
    
    # 6. Kiểm tra các Security Headers cho điểm Best Practices (Lighthouse)
    headers = {k.lower(): v for k, v in req.headers.items()}
    required_headers = [
        "strict-transport-security",
        "x-content-type-options",
        "x-frame-options"
    ]
    print("\n--- KIỂM TRA SECURITY HEADERS (LIGHTHOUSE) ---")
    for h in required_headers:
        val = headers.get(h)
        print_status(f"Header '{h}'", val is not None, val if val else "Thiếu header này!")

except ssl.SSLCertVerificationError as e:
    print_status("5. Xác thực chuỗi tin cậy (Vẫn bị Not Secure)", False, f"Lý do: {e.verify_message}")
except urllib.error.HTTPError as e:
    # Vẫn kết nối HTTPS thành công nhưng route / trả về 404 chẳng hạn
    print_status("5. Xác thực chuỗi tin cậy (Không còn lỗi Not Secure)", True, f"HTTPS hợp lệ (Server trả về mã {e.code})")
except Exception as e:
    print_status("5. Xác thực chuỗi tin cậy", False, str(e))