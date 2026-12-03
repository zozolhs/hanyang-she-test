# 한양EHS PWA
- 동일한 웹 주소에서 Android Chrome, Samsung Internet, iOS/iPadOS Safari 및 Windows Edge/Chrome 설치 지원.
- 로그인과 메인화면의 설치 버튼은 지원 이벤트 또는 iOS에서만 노출. 이미 설치한 앱 및 Android WebView에서는 숨김.
- 온라인 전용 서비스 워커: 동일 프로젝트 GET 페이지 이동만 network-only 처리. 연결 실패 시 업무 내용 없는 503 안내. 인증/데이터 API, 정적 리소스, 업로드, 저장 및 다른 경로는 가로채지 않음.
- Cache Storage, 백그라운드 동기화, 강제 새로고침, 푸시 알림 없음. 기존 브라우저 저장소 및 서버 정책은 변경하지 않음.
- 앱 설치와 서버 접근 권한은 별개. 설치 후 로그인 및 승인 절차는 기존과 동일.
- 롤백 시 서비스 워커 파일을 unregister 전용 파일로 교체 배포한 후 manifest와 설치 UI 제거. 기존 로그인/업무 파일에 대한 변경 없음.
