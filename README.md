# pdfcat

여러 PDF를 열어 두고 정리하고 변환하는 편집기. 서버 없이 브라우저 안에서만 동작하며, 웹 페이지(GitHub Pages)와 Chrome 확장으로 이루어진다.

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
python tests/test_editor.py                      # 편집기
python tests/test_convert.py                     # OCR, 내보내기
npm run build:test -w @pdfcat/extension && python tests/test_extension.py   # 확장
```

## 확장 (`apps/extension`)

보고 있는 PDF(버튼이나 `Alt+Shift+P`)나 PDF 링크(우클릭)를 편집기로 연다. 모든 사이트를 읽는 권한 없이, 누른 탭 안에서 파일을 읽어 넘긴다.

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
  - `components/slider`, `components/choice-menu`: 가는 선 모양의 슬라이더, 버튼을 누르면 뜨는 선택 메뉴
  - `components/changing-text`: 숫자가 바뀌는 글자. 남는 숫자는 미끄러지고 생기고 사라지는 숫자는 fade된다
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
- `commands.ts`: 명령과 단축키 표. 도구, 우클릭 메뉴, 키보드가 함께 쓴다. 새 도구는 여기에 더한다.
- `store.ts`: 현재 상태. 여러 탭에서 열면 편집 동작을 주고받아 모든 탭이 같은 문서를 갖게 한다. 선택과 보고 있는 문서는 탭마다 다르다.
- `session.ts`: 열린 문서와 파일 사본을 브라우저(IndexedDB)에 보관하고 다음에 복원한다. 닫은 문서는 `Ctrl+Z`로 되돌릴 수 있게 최근 10번까지 두고, 다음에 열 때 사본을 지운다.
- `i18n.ts`: 화면의 모든 글 (영어, 한국어). 언어는 브라우저를 따르고, 도구 패널 아래에서 바꾸면 이 브라우저에 보관한다.
- `crop.ts`, `Cropping.tsx`: 자르기. 페이지 보기에서 틀로 정하고, 저장할 때 PDF의 CropBox로 쓴다(잘린 내용은 파일에 남는다).
- `marks.ts`, `Marking.tsx`, `MarksLayer.tsx`: 워터마크와 페이지 번호. 페이지에는 모양만 두고 번호는 문서 속 자리에서 계산한다. 화면과 저장한 PDF가 같은 글꼴을 쓴다.
- `Controls.tsx`: 실행 취소, 저장 버튼과, 좁을 때 무엇부터 숨길지
- `files.ts`: 파일 열기와 끌어다 놓기. 디스크의 위치도 받아 두어 저장 창이 그곳에서 열린다.
- `jobs.ts`: 백그라운드 작업(열기, OCR, 내보내기)과 진행 상황
- `pdf/ocr.ts`, `pdf/unseen-text.ts`: 이미지 속 글자 읽기 (Tesseract, 한국어와 영어)와 그것을 페이지 위에 보이지 않게 얹기. 엔진과 언어 데이터도 우리 사이트에서 받는다.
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
- `pdf/place.ts`, `LinkPopup.tsx`: 링크가 가리키는 그림, 표, 수식을 찾아 링크 옆에 보여 준다
- `pdf/named.ts`: "Fig. 4"처럼 숫자 앞의 이름까지 링크로 묶는다. 색은 숫자에만 넣는다
- `pdf/tint.ts`: 페이지 보기에서 링크 글자를 테마색으로 (저장하거나 내보낸 파일에는 들어가지 않는다)
- `pdf/unread.ts`: 아직 선택할 수 없는 글자가 있을 만한 페이지인지 (OCR 메뉴를 보일지)
- `TurnAgain.tsx`: 메뉴로 회전한 뒤 포인터 자리에 뜨는 회전 버튼
- `pdf/images.ts`, `zip.ts`: 이미지로 PDF 만들기, 이미지 여러 개를 ZIP으로 묶기
- `pdf/arrange.ts`: 저장할 PDF를 만든다(순서, 회전, 삭제, 여러 파일의 페이지 합치기).
