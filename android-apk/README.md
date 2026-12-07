# 한양EHS Android APK
- Android 8 이상, target API 35, 앱 ID kr.co.hanyang.ehs.
- 기존 운영 웹의 WebView 연결 방식. Supabase·계정·권한·업무 데이터와 웹 소스는 변경하지 않음.
- 기존 HANYANG 심볼을 런처 아이콘에 적용. 엑셀·CSV 다운로드, 외부 최상위 URL, 카메라·위치 권한 차단. 시스템 파일 선택기를 통한 기존 업로드 및 PDF·사진(PNG/JPEG/GIF/WebP, 최대 16MiB) 저장 지원. Android 기본 WebView UA 유지.
- 공개 GitHub에는 소스 및 공개 암호화 인증서만 저장. 원본 APK·서명 키·암호는 CMS 암호화 컨테이너 내부에만 보관.
- 최초 빌드의 서명 키를 보존해야 이후 버전 덮어쓰기 설치 가능. 재빌드 때는 보존 키와 암호를 지정하고 versionCode를 올려야 함. 임의 재실행은 새로운 키 생성으로 이어질 수 있으므로 최초 결과 회수 후 재빌드 금지.
- 실제 기기 로그인/메뉴/세션/권한/동시사용 시험은 별도 필요. 앱 설치 파일만 사내 지정 사용자에게 제공하며 서명 키는 배포 금지.

## v1.0.1
- FLAG_SECURE applies to the entire MainActivity from creation, before WebView display; screenshot/recording protections are linked by Android. No external navigation or server policy changes.
- CI generates an aligned unsigned APK and packages it with SDK apksigner for offline signing using the existing v1.0.0 release key. Do not generate a replacement signing identity. Replace the delivery public certificate for future build sessions.

## v1.0.3
- Native Android exit dialog for the exact trusted portal exit confirmation. Confirm closes/removes the app task instead of navigating web history; cancel retains the existing portal behavior. Other web confirmations remain unchanged. FLAG_SECURE and server/export/navigation policies remain unchanged.
