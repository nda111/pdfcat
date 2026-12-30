// pdfcat's news, for "What's new" in the sidebar's foot (corecat's SideFoot, 1.7.0): the newest version's as pages, each with its
// picture (public/news/, of made-up papers only: tests/news_pictures.py), the earlier ones as lines on the last page. From CHANGELOG.md, in fewer words.

import type { News } from '@corecat/ui/components/whats-new'

const at = (name: string) => `${import.meta.env.BASE_URL}news/${name}`

export const NEWS: News[] = [
  {
    version: '2.4.0', date: '2027-01-01', // (the release's day, set as it's released)
    items: [
      {
        en: { title: 'Edit images where they are', text: 'In Markup, change an image’s brightness, contrast, hue, gamma and tone curve, or crop it and cut it to a shape. Opened again, it’s changed from the original.' },
        ko: { title: '이미지를 그 자리에서 편집', text: '마크업에서 이미지의 밝기, 대비, 색조, 감마, 톤 곡선을 바꾸고, 자르거나 원하는 모양으로 오릴 수 있습니다. 다시 열어도 원본에서부터 고칩니다.' },
        picture: at('images.webp'),
      },
      {
        en: { title: 'Any language, kept when saved', text: 'Text you write stays as written in any language when you save: Japanese, Chinese, Arabic, Hindi and more, with symbols and emoji, in other viewers too.' },
        ko: { title: '어떤 언어든 저장해도 그대로', text: '일본어, 중국어, 아랍어, 힌디어 등 어떤 언어로 쓴 글도, 기호와 이모지까지 저장한 그대로 다른 뷰어에서도 보입니다.' },
        picture: at('scripts.webp'),
      },
      {
        en: { title: 'askcat in pdfcat', text: 'With askcat on your server, click its cat or press Ctrl+K: ask about a paper, or have it watermark, sign, fill in, split or tidy your PDFs, each change asked first. In the viewer, its window stays beside the pages.' },
        ko: { title: 'pdfcat 안의 askcat', text: '서버에 askcat이 있으면 고양이를 누르거나 Ctrl+K를 눌러 논문을 묻거나, 워터마크, 서명, 양식 채우기, 나누기 같은 PDF 일을 시킬 수 있습니다. 바꾸기 전에는 늘 먼저 묻고, 뷰어에서는 창이 페이지 옆에 열려 있습니다.' },
        picture: at('ask.webp'),
      },
      {
        en: { title: 'Extract images', text: 'Point at a picture or figure on a page to take it out as a PNG, or save every image in the document at once, in a ZIP.' },
        ko: { title: '이미지 추출', text: '페이지의 사진이나 그림을 가리켜 PNG로 꺼내거나, 문서의 모든 이미지를 ZIP 하나로 한 번에 저장할 수 있습니다.' },
        picture: at('extract.webp'),
      },
    ],
  },
  {
    version: '2.3.0', date: '2026-12-18',
    items: [
      {
        en: { title: 'Add to bibcat, where you want it', text: 'Choose the library, your collections or a new one. The paper’s PDF goes along, as you last saved it.' },
        ko: { title: 'bibcat에 추가할 곳 고르기', text: '라이브러리나 원하는 컬렉션, 새 컬렉션을 골라 추가합니다. 마지막으로 저장한 논문 PDF도 함께 첨부됩니다.' },
        picture: at('where.webp'),
      },
      {
        en: { title: 'Where a preprint came out', text: 'When a reference is cited as its arXiv preprint, the reference check looks for the conference or journal it came out in.' },
        ko: { title: '프리프린트가 실린 곳 찾기', text: '참고문헌이 arXiv 프리프린트로 적혀 있으면, 레퍼런스 검증이 그 논문이 실린 학회나 저널을 찾아 알려 줍니다.' },
        picture: at('published.webp'),
      },
      {
        en: { title: 'Cited at the wrong venue', text: 'The check says so when a paper came out somewhere else, such as a workshop cited as the conference itself.' },
        ko: { title: '게재처가 다르면 표시', text: '워크숍 논문을 본 학회 논문으로 적은 것처럼 실제로 실린 곳이 다르면, 레퍼런스 검증이 알려 줍니다.' },
        picture: at('venue.webp'),
      },
    ],
  },
  {
    version: '2.2.0', date: '2026-12-17',
    items: [
      {
        en: { title: 'Related works, in bibcat', text: 'Choose Related works in a paper’s menu: bibcat shows what it cites and what cites it, without adding it to your library.' },
        ko: { title: 'bibcat에서 관련 논문 보기', text: '논문의 메뉴에서 관련 논문을 고르면 bibcat이 이 논문이 인용한 논문과 이 논문을 인용한 논문을 보여 줍니다. 라이브러리에 추가하지는 않습니다.' },
      },
      {
        en: { title: 'Papers keep their own titles', text: 'Added to bibcat or cited as BibTeX, a paper is named by its title, however short, and never by arXiv’s stamp in its margin.' },
        ko: { title: '논문 제목을 그대로', text: 'bibcat에 추가하거나 BibTeX로 인용할 때 짧은 제목도 논문 제목 그대로 쓰고, 여백에 찍힌 arXiv 표시를 제목으로 잡지 않습니다.' },
      },
      {
        en: { title: 'Found by its number', text: 'pdfcat reads the DOI and the arXiv number a PDF carries, so bibcat finds the paper’s record, with all its authors.' },
        ko: { title: '번호로 찾기', text: 'PDF에 담긴 DOI와 arXiv 번호를 읽어 넘기므로, bibcat이 논문의 서지 정보를 저자까지 빠짐없이 찾습니다.' },
      },
    ],
  },
  {
    version: '2.1.0', date: '2026-12-17',
    items: [
      { en: { title: 'Your PDFs in dbcat', text: 'Open from dbcat, beside Open files (Ctrl+Shift+O); the bookshelf’s files are there now.' }, ko: { title: 'dbcat에 있는 내 PDF', text: '파일 열기 옆의 dbcat에서 열기(Ctrl+Shift+O)로 엽니다. 책장의 파일도 이제 여기 있습니다.' } },
      { en: { title: 'Save puts it back', text: 'A document from dbcat is saved to the same file, as a new version; the arrow beside Save has Save to dbcat and Download.' }, ko: { title: '저장하면 제자리에', text: 'dbcat에서 연 문서는 같은 파일의 새 버전으로 저장됩니다. 저장 옆 화살표에 dbcat에 저장과 내려받기가 있습니다.' } },
      { en: { title: 'Arrow keys in the page view', text: '←/→ go a page at a time, or sideways when zoomed in; Ctrl+←/→ always by page.' }, ko: { title: '페이지 보기의 방향키', text: '←/→로 한 페이지씩, 확대했을 때는 옆으로 움직입니다. Ctrl+←/→는 언제나 페이지 단위입니다.' } },
      { en: { title: 'Safer links and printing', text: 'Links open only sites and mail, and a PDF’s scripts don’t run when it’s printed.' }, ko: { title: '더 안전한 링크와 인쇄', text: '링크는 웹 사이트와 메일만 열고, 인쇄할 때 PDF 안의 스크립트가 실행되지 않습니다.' } },
    ],
  },
  {
    version: '2.0.6', date: '2026-12-14',
    items: [{ en: { title: 'Lists give again at their ends', text: 'On a phone, a list pulled past its end with a finger gives, as before.' }, ko: { title: '목록 끝의 당김', text: '폰에서 목록을 끝 너머로 당기면 예전처럼 살짝 늘어납니다.' } }],
  },
  {
    version: '2.0.5', date: '2026-12-14',
    items: [{ en: { title: 'Newer pdfcat, told by your server', text: 'A CSW Studio server’s own command can tell of a newer pdfcat.' }, ko: { title: '새 pdfcat 알림', text: 'CSW Studio 서버의 명령이 새 pdfcat이 나왔는지 알려 줍니다.' } }],
  },
  {
    version: '2.0.4', date: '2026-12-14',
    items: [
      { en: { title: 'Allowed sites stay allowed', text: 'A server’s own site you allowed keeps working with the extension after an update or a restart.' }, ko: { title: '허용한 사이트 유지', text: '확장에 허용한 서버 사이트가 확장을 업데이트하거나 브라우저를 다시 켜도 계속 동작합니다.' } },
      { en: { title: 'Picking a page, easier to follow', text: 'A page picked in the grid shows a little more slowly.' }, ko: { title: '페이지 선택이 눈에 보이게', text: '페이지 그리드에서 고른 페이지가 조금 더 천천히 표시됩니다.' } },
    ],
  },
  {
    version: '2.0.3', date: '2026-12-14',
    items: [{ en: { title: 'Already in bibcat', text: 'Adding a paper bibcat has says it’s there already, not “0 added”.' }, ko: { title: '이미 bibcat에 있음', text: 'bibcat에 이미 있는 논문을 추가하면 "0건 추가" 대신 이미 있다고 알려 줍니다.' } }],
  },
  {
    version: '2.0.2', date: '2026-12-13',
    items: [
      { en: { title: 'The shared account window', text: 'How the sync is going, your vault password, and a dot on the account button when something’s wrong.' }, ko: { title: '공용 계정 창', text: '동기화 상태와 보관함 암호를 보여 주고, 문제가 있으면 계정 버튼에 점이 표시됩니다.' } },
      { en: { title: 'Pages dragged as picked', text: 'Dragging carries the pages picked before, and dropping past the last row puts them at the end.' }, ko: { title: '고른 페이지를 함께 끌기', text: '미리 고른 페이지를 함께 끌고, 마지막 줄 뒤에 놓으면 맨 끝에 들어갑니다.' } },
    ],
  },
  {
    version: '2.0.1', date: '2026-12-13',
    items: [{ en: { title: 'The loading circle in the middle', text: 'As pdfcat first loads, its circle is in the middle of the screen.' }, ko: { title: '가운데의 로딩 표시', text: 'pdfcat을 처음 불러올 때 로딩 표시가 화면 가운데에 나옵니다.' } }],
  },
  {
    version: '2.0.0', date: '2026-12-13',
    items: [
      { en: { title: 'One account for the CSW Studio apps', text: 'Connect to your own server from Account: your pipelines and signatures in all your browsers.' }, ko: { title: 'CSW Studio 앱 공용 계정', text: '계정에서 내 서버에 연결하면 파이프라인과 서명을 모든 브라우저에서 씁니다.' } },
      { en: { title: 'Your vault password', text: 'Signatures and files locked in your browser, so your server can’t read them.' }, ko: { title: '보관함 암호', text: '서명과 파일을 브라우저에서 잠가 보내므로 서버도 읽을 수 없습니다.' } },
      { en: { title: 'bibcat and other apps through your server', text: 'Papers go to bibcat, and other apps open PDFs in pdfcat.' }, ko: { title: '서버를 거쳐 다른 앱과', text: '논문을 bibcat에 넘기고, 다른 앱이 pdfcat에서 PDF를 엽니다.' } },
      { en: { title: 'Phones and tablets', text: 'A viewer laid out for touch, with pinch zoom and a drawer to swipe.' }, ko: { title: '폰과 태블릿', text: '터치에 맞춘 뷰어로, 두 손가락 확대와 밀어서 여는 서랍이 있습니다.' } },
      { en: { title: 'BibTeX and links in papers', text: 'A paper’s BibTeX to copy or save, and citations and figure mentions made into links.' }, ko: { title: 'BibTeX와 논문 속 링크', text: '논문의 BibTeX를 복사하거나 저장하고, 인용 번호와 그림 언급을 링크로 만들어 줍니다.' } },
    ],
  },
]

export const RELEASES = 'https://github.com/nda111/pdfcat/releases'
