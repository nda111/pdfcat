# pdfcat

여러 PDF를 열어 두고 정리하고 변환하는 편집기. 서버 없이 브라우저 안에서만 동작하며, 웹 페이지(GitHub Pages)와 Chrome 확장으로 이루어진다.

파일은 브라우저 밖으로 나가지 않는다. 참고문헌 검증만 예외로, 사용자가 시작했을 때 고른 항목의 제목, 첫 저자, DOI, arXiv 번호를 Crossref, DataCite, Semantic Scholar에 보낸다.

## 개발

[uv](https://docs.astral.sh/uv/)만 있으면 된다. Node.js와 npm도 `.venv`에 설치된다.

```sh
uv sync
source .venv/bin/activate
npm ci

npm run dev              # 편집기: http://localhost:5173/
npm run dev:extension    # 확장
npm run build            # 둘 다 빌드: apps/web/dist, apps/extension/.output/chrome-mv3
npm run typecheck
```

브라우저 테스트 (빌드한 뒤):

```sh
playwright install chromium                      # 처음 한 번
npm run build:test -w @pdfcat/extension          # 확장 테스트에 필요
python tests/run.py                              # 전부, 동시에 4개까지
python tests/run.py pages view                   # 고친 곳만: pages, view, documents, tools, protect, files, viewer, convert, rewrite, forms, marks_copied, arranging, codes, looks, scan, pipeline, references, extension
```

## 확장 (`apps/extension`)

PDF 페이지, PDF 링크, 툴바 버튼의 우클릭 메뉴에서 뷰어(새 창)나 편집기로 연다. 툴바 버튼을 누르면 설정 화면이 열린다. 모든 사이트를 읽는 권한 없이, 누른 탭 안에서 파일을 읽어 넘긴다.

"PDF를 항상 pdfcat으로 열기"(`entrypoints/setup`, `always.ts`)를 켜면 그때 모든 사이트의 권한을 묻고, PDF 페이지마다 브라우저의 뷰어 대신 pdfcat 뷰어를 그 자리에 보인다(`replace.ts`). 주소는 원래 PDF의 것 그대로다. 페이지가 막으면 그 탭이 뷰어로 바뀐다.

웹 페이지를 PDF로(`page.ts`, `entrypoints/web`): 페이지 우클릭 메뉴나 편집기에 넣은 주소로, 보이는 그대로를 HTML 하나로 모아 편집기에 넘기고 편집기가 종이에 앉힌다. 주소로 할 때는 그 사이트의 권한만 그때 묻는다.
뷰어의 "주소로 열기"(`WebDialog.tsx`, `background.ts`의 `openAt`)도 확장이 그 주소의 PDF를 읽어 뷰어에 탭으로 넘긴다. 허용하지 않은 사이트는 같은 창에서 먼저 묻는다.

개발 서버(`localhost:5173`)와 함께 써 보려면 `npm run build:local -w @pdfcat/extension` 뒤에 `chrome://extensions`에서 개발자 모드를 켜고
`apps/extension/.output/chrome-mv3-localhost` 폴더를 "압축해제된 확장 프로그램을 로드합니다"로 연다.

## 아이콘 (`apps/assets/icons`)

`raw/`의 고양이로 임시 아이콘을 만든다. 바꾼 뒤에는 `python apps/assets/icons/make.py`.

## 공통 디자인 (`packages/ui`)

- 색, 모서리, 글꼴: `src/styles.css`. 앱에서는 `bg-card`, `text-primary` 같은 Tailwind 클래스로 쓴다.
- 움직임: `src/motion.ts`의 프리셋(`fade`, `pop`, `transitions`)을 쓰고, 시간이나 곡선을 따로 적지 않는다.
- 여러 곳에서 쓰는 것은 여기에 둔다:
  - `components/scroll-area`: 끝에서 튕기는 스크롤과 얇은 스크롤바 (tabcat에서 가져옴)
  - `components/glide-list`: 보이는 항목만 만드는 목록. 자리가 바뀌면 미끄러져 간다
  - `components/side-panel`: 크기를 바꾸고, 닫거나 화면을 다 쓰게 할 수 있는 옆 패널
  - `components/tooltips`: 서비스 공통 툴팁 (tabcat 디자인). 앱에 하나만 두면 모든 `title`이 이 모양으로 나온다
  - `components/segmented`: 몇 개 중 하나를 고르는 알약 모양 아이콘 버튼
  - `components/sortable-list`: 손잡이를 잡고 순서를 바꾸는 짧은 목록
  - `components/editable-text`: 클릭하면 입력 칸이 되는 글자
  - `components/action-menu`: 우클릭 메뉴. 항목에 적힌 단축키는 메뉴가 열려 있을 때도 동작한다
  - `components/button-menu`: 버튼을 누르면 뜨는, 할 일을 고르는 메뉴
  - `components/slider`, `components/choice-menu`: 가는 선 모양의 슬라이더, 버튼을 누르면 뜨는 선택 메뉴
  - `components/select`: 고른 값을 보이는 드롭다운. 값이 바뀌면 글자가 cross-fade되고 폭도 따라간다
  - `components/resizes`: 내용의 높이가 바뀌면 그 높이로 자라거나 줄어드는 상자
  - `components/cross-fade`: 한 자리의 내용이 다른 것으로 바뀔 때, 있던 모습을 복사해 새 내용 위에서 사라지게 한다 (뷰어의 탭)
  - `components/changing-text`: 숫자가 바뀌는 글자. 남는 숫자는 미끄러지고 생기고 사라지는 숫자는 fade된다
  - `components/color-picker`: 색 하나를 고르는 팔레트 (직접 입력, 브라우저의 색 선택기)
  - `components/copy-box`: 오른쪽 위에 복사 버튼이 있는 글 상자 (주소, 코드)
  - `components/selection-frame`: 무언가의 한 부분을 고르는 틀 (자르기. 마크업과 서명도 이것을 쓸 예정)
  - `lib/smoothly`: 화면의 많은 부분이 한꺼번에 바뀔 때 cross-fade (언어 변경. View Transitions)
  - `components/radio`, `components/spinner`: 라디오 버튼, 로딩 표시
  - `components/zoom-control`, `lib/wheel-zoom`: 배율 조절 막대와 `Ctrl`+스크롤 배율 조절
  - `lib/keys`: 단축키 판별 (한글 입력 상태에서도)
  - `lib/folding`: 패널이 접히고 펴지는 동안 옆의 내용을 최종 폭으로 한 번만 배치하게 한다. 배치를 끝낸 다음에 움직이기 시작한다(`useFold`)
  - `lib/press`: 누르기와 끌기 (페이지, 문서, 범위 선택, 패널 크기)
- 컴포넌트 추가: `packages/ui`에서 `npx shadcn add <이름>`.

## 편집기 (`apps/web/src`)

- `documents.ts`: 열린 문서와 모든 편집(실행 취소, tree). 화면과 무관한 순수 함수다.
- `windows.ts`: 편집기와 뷰어. 같은 앱이고 주소(`#edit`, `#view/이름`)로 나뉜다. 편집기는 여러 문서를 모든 탭에서 함께 쓰고, 뷰어는 창마다 파일 하나만 가지며 보관도 따로 한다(`SPACE`). 서로에게는 요청할 때만 파일을 그때의 상태로 넘긴다
- `reading.ts`: 뷰어에서만 쓰는 것. 보는 방법, 지금 보이는 자리, 파일 내용의 해시로 기억하는 읽던 자리
- `ViewerTabs.tsx`: 뷰어에 파일을 더 열면 나오는 탭. 확장이 PDF 주소에 띄운 뷰어에서 더 열면, 그 브라우저 탭이 pdfcat 주소로 옮겨 가 모두 탭으로 연다(`extension.ts`의 `moveOn`, 확장의 `background.ts`)
- `calm.ts`: 빠르게 스크롤하는 동안 쪽 그리기와 링크 찾기를 미루기 (지나가는 쪽은 그리지 않는다)
- `OutlinePanel.tsx`, `pdf/outline.ts`: 뷰어의 목차와 페이지 축소판. 파일에 목차가 없으면 본문의 제목에서 찾는다
- `ReadingBars.tsx`: 뷰어의 문서 이름, 쪽 이동, 두 쪽 보기, 종이 색, 보기만 회전
- `install.ts`, `offline.js`, `public/app.webmanifest`: 설치형 앱. 인터넷 없이도 열리고(서비스 워커는 빌드할 때 `vite.config.ts`가 만든다) PDF 연결 프로그램으로 고를 수 있다
- `commands.ts`: 명령과 단축키 표. 도구, 우클릭 메뉴, 키보드가 함께 쓴다. 새 도구는 여기에 더한다.
- `store.ts`: 현재 상태. 여러 탭에서 열면 편집 동작을 주고받아 모든 탭이 같은 문서를 갖게 한다. 선택과 보고 있는 문서는 탭마다 다르다.
- `session.ts`: 열린 문서와 파일 사본을 브라우저(IndexedDB)에 보관하고 다음에 복원한다. 닫은 문서는 `Ctrl+Z`로 되돌릴 수 있게 최근 10번까지 두고, 다음에 열 때 사본을 지운다.
- `i18n.ts`: 화면의 모든 글 (영어, 한국어). 언어는 브라우저를 따르고, 도구 패널 아래에서 바꾸면 이 브라우저에 보관한다.
- `crop.ts`, `Cropping.tsx`: 자르기. 페이지 보기에서 틀로 정하고, 저장할 때 PDF의 CropBox로 쓴다(잘린 내용은 파일에 남는다).
- `marks.ts`, `Marking.tsx`, `MarksLayer.tsx`: 워터마크(글, 이미지)와 페이지 번호. 이미지는 PNG와 JPEG로 넣고 SVG 등은 크게 그려서 넣는다. 페이지에는 모양만 두고 번호는 문서 속 자리에서 계산한다. 화면과 저장한 PDF가 같은 글꼴을 쓴다.
- `markup.ts`, `MarkingUp.tsx`, `MarkupLayer.tsx`, `Writers.tsx`: 마크업(형광펜, 밑줄, 취소선, 펜, 메모, 글상자, 선, 화살표, 도형). 자리는 페이지의 비율로 두어 회전과 자르기를 따라가고, 한 번 그릴 때마다 실행 취소 한 단계가 된다. 파일에 이미 있던 주석도 같은 방법으로 고친다
- `shapes.ts`: 도형. 모두 베지어 패스이고 점과 핸들로 고친다. 합치기, 빼기, 교차, 제외는 `path-bool`(MIT)이 계산한다
- `earlier.ts`: 이전 버전이 브라우저에 보관한 것을 지금 형식으로 바꾼다
- `tool-steps.ts`: 도구 안에서만 쓰는 실행 취소. 도구를 끝내면 사라진다
- `Properties.tsx`, `pdf/properties.ts`: 문서 속성. 보기, 제목과 작성자 등 고치기, 모두 지우기
- `Finding.tsx`, `pdf/find.ts`: 글자 찾기. 보이지 않는 페이지와 OCR로 읽은 글자까지 찾는다
- `form.ts`, `FieldLayer.tsx`, `pdf/fields.ts`, `pdf/fill.ts`: 양식 채우기. 값은 페이지와 함께 두고 저장할 때 파일의 양식 칸에 쓴다
- `Locks.tsx`: 암호가 있는 파일 열기, 보호해서 저장(암호, 인증서 서명, 또는 둘 다), 서명이 무효가 된다는 경고. 암호와 인증서는 보관하지 않는다
- `CompareView.tsx`, `pdf/compare.ts`: 두 문서 비교. 문서 전체의 낱말을 맞추므로 쪽이 밀려도 된다. 뷰어에서도 쓸 수 있게 문서의 이름과 페이지만 받는다
- `pdf/looks.ts`: 그 비교에서 글자가 아닌 것(그림, 도형, 선). 글자 없이 그린 쪽에서 덩어리를 찾아 모양으로 짝을 맞추므로 자리가 옮겨져도 된다
- `pdf/lost.ts`: 문서 안 링크가 가리키는 곳. 파일에 쪽만 남아 있으면 이름과 링크에 적힌 글로 자리를 찾는다
- `pdf/diff.ts`: 비교한 것을 한 PDF로. 이후 문서에 추가된 글을 칠하고, 빠진 글은 넓힌 여백에 적는다
- `references/ReportMenu.tsx`, `references/report*.ts`: 보고서 내보내기 (참고문헌 검증, 숨은 프롬프트)
- `HiddenDialog.tsx`, `pdf/hidden.ts`: 숨은 프롬프트 찾기. 그려 본 페이지에서 글자 자리에 보이는 것이 있는지 보고, AI에게 지시하는 문구를 규칙으로 찾는다
- `pdf/form-fields.ts`, `FieldLayer.tsx`: 양식 칸(글자, 체크박스, 라디오 버튼, 드롭다운, 목록 상자, 서명)을 넣고 고치고 빼기 (마크업의 `field`), 채우기
- `Signing.tsx`: 그리기, 글자, 이미지로 서명 만들기. 마크업의 `picture`로 페이지에 넣는다
- `pdf/protect.ts`, `pdf/certificate.ts`: 잠그고 서명하기, 잠금 풀기. `pdf/wrapped.ts`: ML-KEM으로 잠근 파일(pdfcat에서만 열린다). `pdf/signs.ts`: 파일에 있는 서명이 그 뒤로 바뀌지 않았는지 보기(신원은 확인하지 않는다)
- `Compress.tsx`, `pdf/smaller.ts`, `pdf/shrink/`: 압축. 파일의 구조는 두고 조각만 줄인다: 그림은 놓인 크기에 맞는 화소로(`pictures.ts`), Type 1 글꼴은 CFF로(`type1.ts`), TrueType은 쓰는 글자만(`truetype.ts`), 그리기 명령은 짧게(`content.ts`)
- `Flatten.tsx`, `pdf/flatten.ts`: 평탄화. 채운 양식과 마크업을 페이지 내용으로 그려 넣은 사본을 만든다. 링크와 메모는 남기고, 모양이 없는 양식 값은 먼저 채워 그린다. 파이프라인 단계로도 쓴다
- `pdf/ghost.ts`, `pdf/ghost.worker.ts`: PDF/A. Ghostscript(WASM)를 처음 쓸 때 받아 브라우저 안에서 돌린다
- `copied.ts`: 마크업 복사, 잘라내기, 붙여넣기. 다른 창의 것은 그 창에 물어 받는다
- `arranging.ts`, `ArrangeMenu.tsx`: 마크업 정렬, 간격, 앞뒤 순서, 마그넷
- `pipeline.ts`, `PipelineDialog.tsx`, `Blocks.tsx`: 파이프라인. 블록을 쌓아 함수처럼 만들고(안에 블록을 넣는 것, 다른 파이프라인을 부르는 것 포함), 문서나 파일을 넣어 실행한다. 이 브라우저에 보관하고 파일로 주고받는다. 단계마다 받고 내는 문서 수를 실제 쪽 수로 미리 계산해(`check`) 안 되는 것을 실행 전에 알린다
- 설치된 앱: 운영체제의 파일 탐색기에서 PDF를 열면, pdfcat이 기본 앱이거나 "연결 프로그램"으로 고른 경우 앱의 뷰어로 열린다(`public/app.webmanifest`의 `file_handlers`, `launchQueue`). "뷰어로 열기", "편집기로 열기"는 지금 창이 열린 곳을 따른다: 앱 창에서는 앱 창(크롬 151부터), 브라우저 탭에서는 탭
- `Fixing.tsx`, `fixing.ts`, `scan/look.ts`, `pdf/fix.ts`: 스캔 보정과 각도 회전. 종이의 밝기, 잉크의 진하기, 기울기를 재고(`look.ts`), 위아래는 OCR로 읽히는 쪽을 고른다. 그림은 다시 압축하지 않고 원본의 사본에서 내용을 돌리고 블렌드 모드(ColorDodge, ColorBurn)로 종이를 희게, 잉크를 검게 하는 층을 얹는다. 페이지의 `fixed.from`이 원본이라 다시 보정해도 원본에서 시작한다
- `scan/`: 종이를 찍은 사진을 스캔처럼. 종이의 네 가장자리를 곡선으로 따라가 펴고 조명을 고르게 한다(`flatten.ts`)
- `pdf/read-pages.ts`: 글자가 없는 페이지를 OCR로 읽어 위에 얹기
- `pdf/mend.ts`: 깨진 파일에서 남은 페이지를 모아 다시 만들기. 그런 파일을 열면 저절로 한다
- `About.tsx`: 정보. 개인정보 안내는 `privacy.html`과 `privacy.ts`
- `turns.ts`: 회전한 페이지 위의 자리 계산. 저장하는 worker도 쓰므로 `window`를 쓰는 파일을 가져오지 않는다.
- `Controls.tsx`: 실행 취소, 저장 버튼과, 좁을 때 무엇부터 숨길지
- `files.ts`: 파일 열기와 끌어다 놓기. 디스크의 위치도 받아 두어 저장 창이 그곳에서 열린다.
- `jobs.ts`: 백그라운드 작업(열기, OCR, 내보내기)과 진행 상황
- `pdf/ocr.ts`, `pdf/unseen-text.ts`: 이미지 속 글자 읽기(PP-OCR 모델 두 개를 ONNX Runtime으로, `ocr/`)와 그것을 페이지 위에 보이지 않게 얹기. 엔진과 모델(`apps/web/models/`)도 우리 사이트에서 받는다.
- `pdf/layout.ts`: 글자의 위치로 줄, 단, 문단, 제목을 알아내 Markdown, HTML, 텍스트로 쓴다.
- `pdf/pptx.ts`, `pdf/shapes.ts`: PowerPoint로 내보내기. 문단은 글상자로, 선과 도형은 벡터 도형으로
- `pdf/docx.ts`: Word로 내보내기. 글꼴, 색, 단, 표를 살리고 줄번호와 머리글은 Word의 기능으로
- `pdf/regions.ts`: 페이지에서 표, 그림, 수식, 줄번호 찾기
- `pdf/look.ts`: 비슷한 글꼴 고르기, 글자의 색과 폭 재기
- `pdf/ooxml.ts`: Excel로 내보내기, Office 파일의 공통 부분
- `pdf/sheets.ts`: Word, PowerPoint, Excel, Markdown, HTML을 PDF로. 화면 밖에서 배치하고 쪽을 나눈 뒤, 글자는 글꼴을 넣어 벡터로 쓰고 나머지는 그림으로 깐다(글꼴에 없는 글자는 그림으로 두고 보이지 않는 글자를 얹는다). 파일 속 스크립트는 실행하지 않고 외부 자원도 불러오지 않는다
- `pdf/office.ts`, `pdf/xlsx.ts`, `pdf/charts.ts`: 그 배치에서 Word와 PowerPoint, Excel, Excel의 차트를 맡는다
- `pdf/fonts.ts`, `pdf/dress.ts`, `pdf/letters.ts`, `pdf/real-text.ts`: 벡터 글자. 앱에 든 글꼴에서 쓰인 글자만 잘라 내(HarfBuzz), 그 글꼴로 배치하고, 글자마다 자리를 재어, PDF에 쓴다. 글꼴은 필요한 것만 받는다. Carlito(Calibri 대신), Caladea(Cambria), Arimo(Arial), Tinos(Times New Roman), Cousine(Courier New), Noto Sans KR, 나눔명조, Noto Sans Symbols 2이고 모두 SIL Open Font License 1.1이다. 라이선스 전문은 글꼴과 함께 `fonts/`에 배포된다
- `pdf/references.ts`, `pdf/cited.ts`: 인용이 가리키는 참고문헌 찾기, 저자·제목·학회 나누기
- `references/`: 참고문헌 검증
  - `list.ts`: 문서의 참고문헌 목록 전체와 항목마다의 제목, 저자, 연도, 번호, 종류
  - `lookup.ts`: 서지 데이터 조회. 곳마다 하나씩 차례로, 허용하는 속도로 묻는다. 페이지가 연결할 수 있는 주소는 `vite.config.ts`의 CSP에 있다
  - `compare.ts`, `check.ts`: 찾은 문헌이 적힌 문헌인지 제목, 저자, 연도를 직접 비교해 판정한다. 답을 못 받은 것은 "찾지 못함"이 아니라 "확인할 수 없음"이다
  - `store.ts`, `ReferencesDialog.tsx`, `QuickCheck.tsx`: 문서마다의 결과, 검증 창, 본문의 인용을 눌렀을 때의 확인
  - `report.ts`, `report-*.ts`: 보고서. 내용은 하나이고 Word, Excel, PDF, HTML, Markdown은 저마다 그 형식에 맞게 쓴다
- `pdf/place.ts`, `LinkPopup.tsx`: 링크가 가리키는 그림, 표, 수식을 찾아 링크 옆에 보여 준다
- `pdf/annotate.ts`: 마크업을 PDF 주석으로 쓴다. 다른 프로그램에서도 고칠 수 있고, 모양(AP)도 함께 넣는다. 파일에 있던 주석을 고치면 작성자와 답글을 남긴 채 그 주석을 바꾼다
- `pdf/annotations.ts`, `pdf/marked.ts`: 파일에 있는 주석을 마크업으로 읽는다(워커에서, 주석이 있는 파일만). 그대로 그릴 수 없는 것(도장, 구름 테두리 등)은 지우기만 된다
- `pdf/frames.ts`, `pdf/encode.ts`: 창이 숨겨져 있어도 작업이 계속되게 한다 (화면 갱신을 기다리지 않고 그리기, worker에서 이미지 파일 만들기)
- `pdf/named.ts`: "Fig. 4"처럼 숫자 앞의 이름까지 링크로 묶는다. 색도 이름까지 넣는다
- `pdf/tint.ts`: 페이지 보기에서 링크 글자를 테마색으로 (저장하거나 내보낸 파일에는 들어가지 않는다)
- `pdf/codes.ts`, `pdf/codes.worker.ts`, `pdf/coded.ts`(코드가 있어 보이는 곳 찾기. 압축할 때 바코드 그림의 화소를 지키는 데도 쓴다): QR코드와 바코드 읽기(zxing). 코드가 있어 보이는 쪽에서만 도구를 불러온다
- `pdf/unread.ts`: 아직 선택할 수 없는 글자가 있을 만한 페이지인지 (OCR 메뉴를 보일지)
- `TurnAgain.tsx`: 메뉴로 회전한 뒤 포인터 자리에 뜨는 회전 버튼
- `pdf/images.ts`, `zip.ts`: 이미지로 PDF 만들기, 이미지 여러 개를 ZIP으로 묶기
- `pdf/arrange.ts`: 저장할 PDF를 만든다(순서, 회전, 삭제, 여러 파일의 페이지 합치기).

## 라이선스

© 2026 Yu Geunhyeok. [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0-only).

누구나 쓰고, 고치고, 배포할 수 있다. 고친 것을 배포하거나 네트워크로 서비스하면 그 소스도 같은 라이선스로 공개해야 한다. pdfcat으로 만든 PDF에는 아무 조건도 붙지 않는다.

pdfcat이라는 이름과 로고는 이 라이선스로 주지 않는다. 고친 것을 배포할 때는 다른 이름과 로고를 쓴다.

사용한 라이브러리, 글꼴, 데이터의 라이선스는 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)에 있다. 빌드할 때 저절로 갱신되고(`vite.config.ts`), 같은 내용이 사이트에 `licenses.txt`로 배포된다.
