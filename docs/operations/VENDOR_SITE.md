# 업체용 신청 주소 (Cloudflare Pages)

업체에는 EHS 주소 대신 별도 주소를 준다. 올라가는 것은 신청 화면 파일뿐이고, 신청 내용은 업체 브라우저에서 EHS 서버로 바로 간다.

## Cloudflare 설정 (처음 한 번)

| 칸 | 값 |
|---|---|
| Production branch | `main` |
| Framework preset | None |
| Build command | `node scripts/vendor-site.mjs` |
| Build output directory | `vendor-site` |

- GitHub 앱은 이 저장소 하나에만 허용한다.
- Settings > Build > Branch control에서 Preview를 **None**으로 둔다.
- Cloudflare 계정은 2단계 인증을 켠다. 이 계정을 빼앗기면 신청 화면이 바뀔 수 있다.

`main`이 바뀌면 저절로 다시 올라간다. 결과에 EHS 주소가 남아 있으면 `scripts/vendor-site.mjs`가 실패해서 올라가지 않는다.
