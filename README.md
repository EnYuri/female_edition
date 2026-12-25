# Female_edition_by_Female-cupwhi_by_EnYuri

야생암컷에마님을 두려워 하는.

# ♀️ 어두운 에마님 진실 ♀️

AI 활용으로 작성된 모독적인 모듈.

## 사용 설명서

### 설치와 첫 설정

Female-cupwhi는 Foundry VTT v13·v14의 채팅, 화면, 전투, 이미지, 음악을 한곳에서 설정하는 모듈입니다. 여러 게임 시스템을 지원합니다. 모듈 UI는 한국어·영어·일본어, 내장 Tidy Classic 시트는 한국어·영어를 지원합니다.

1. **애드온 모듈 설치**에 아래 주소를 입력하세요. 수동 설치 시 매니페스트 경로는 `Data/modules/female_edition/module.json`입니다.
   [최신 릴리스 매니페스트](https://github.com/EnYuri/female_edition/releases/latest/download/module.json)
2. 월드의 **모듈 관리**에서 **Female-cupwhi**를 켜고 월드에 접속합니다.
3. **게임 설정 → 모듈 설정 → Female-cupwhi: 통합 설정 패널 → 설정 열기**에서 변경한 뒤 저장하세요.

새로고침 안내가 뜨면 설정을 저장한 뒤 새로고침하세요. 업데이트로 매니페스트가 바뀐 경우 GM은 설정 화면(Setup)으로 돌아가 월드를 다시 시작해야 합니다.

### 글꼴과 화면 테마

**일반 → 폰트**에서 **커스텀 폰트 적용**을 켜고 글꼴을 고르세요. 내 PC나 모듈의 `font/` 폴더에 있는 글꼴은 **유저(로컬) 폰트 사용**을 켠 뒤 선택하거나 이름을 입력합니다. **시스템 폰트 불러오기**에는 브라우저 권한이 필요할 수 있습니다. 토큰 이름표·커서와 그리기·지도 노트의 글꼴 적용도 따로 정할 수 있습니다.

**GM 폰트 설정 강제**는 기본 꺼짐입니다. GM이 켜고 저장하면 모든 플레이어가 GM의 폰트 사용 여부, 글꼴, 토큰 이름표·캔버스 적용 설정을 따릅니다. 플레이어는 이 항목을 수정할 수 없습니다. 시스템 폰트는 각자 설치해야 같은 글꼴로 보입니다.

**일반 → 레트로 테마**는 창과 UI를 각진 픽셀풍으로 바꿉니다. 글꼴과 테마는 각각 켜고 끌 수 있습니다.

### 채팅

- **마크다운과 편집** — **채팅 기능**에서 켜면 `**굵게**` 같은 서식을 쓸 수 있습니다. 수정 권한이 있는 메시지의 연필이나 **메시지 수정** 메뉴로 마크다운·HTML 원문을 편집하세요. `Enter`로 저장, `Shift+Enter`로 줄바꿈, `Esc`로 취소합니다. v14에서 붙여넣은 서식을 유지하려면 **채팅 입력 붙여넣기 시 서식 제거**를 끄세요(기본 켜짐).
- **연속 메시지 병합** — **채팅 병합**에서 같은 토큰·액터·플레이어의 연속 메시지를 묶습니다. 주사위·채팅 카드 포함 여부와 이름·포트레이트 표시 방식을 정할 수 있습니다.
- **포트레이트와 외형** — **포트레이트**에서 초상화 크기·모양·표시 대상을, **채팅 외형**에서 배경·사용자 색상·글자 크기·간격을 정합니다. 아이템 카드 아이콘은 기본으로 잘립니다. 전체를 보려면 자르기를 끄세요.
- **시스템 메시지 색상** — **채팅 외형**에서 일반 채팅의 유저 색상을 꺼도 시스템 메시지에만 GM 색상을 입힐 수 있습니다. 내레이터 명령과 라운드 표시는 제외됩니다.
- **이미지 보내기** — 채팅 입력창에 이미지를 붙여넣거나 드롭한 뒤 전송하세요. **이미지 업로드** 버튼은 입력창이나 채팅 컨트롤 메뉴에 있습니다. 서버 이미지는 `!ci|이미지/경로.webp!`로 삽입하고, 채팅 이미지는 클릭해 확대합니다. 직접 업로드 권한이 없으면 접속 중인 GM을 거치며, 실패 시 이미지가 메시지에 포함될 수 있습니다.
- **타이핑 알림과 채팅 정리** — **채팅 기능**에서 입력 중 표시와 화면에 남길 메시지 수를 정합니다. 이전 메시지는 월드에 보관됩니다.

### 채팅 아카이브 저장

1. 채팅 컨트롤 메뉴의 **채팅 로그 내보내기(PDF/HTML)** 버튼을 누릅니다.
2. 전체 로그 또는 범위를 선택합니다. 내게 보이는 메시지에 귓속말 제외 설정까지 적용한 뒤, 가장 오래된 메시지부터 1번으로 셉니다.
3. 웹 브라우저에서는 열린 아카이브에서 **HTML 저장** 또는 **인쇄 / PDF**를 선택합니다. Foundry 데스크톱 앱에서는 HTML 아카이브를 저장한 뒤 Chrome 또는 Edge로 열어 **인쇄 → PDF로 저장**하세요.

**아카이브**에서 이미지·폰트 포함 여부, PDF 이미지 품질, 귓속말 제외 여부를 정합니다. GM이 귓속말을 포함하면 GM에게 보이는 비공개 대화도 저장될 수 있습니다. Firefox에서 저장한 PDF가 너무 크면 Chrome이나 Edge에서 인쇄해 보세요.

### 무대 채팅과 내레이터

- **무대 채팅** — 액터 시트 머리말이나 디렉터리 메뉴에서 **무대에 추가**를 누르세요. 채팅창에서 무대 발화자를 고르면 대사가 포트레이트와 함께 표시됩니다. 감정 전환, 이전 대사 불러오기, 대사창 닫기를 지원합니다. 표시 이름과 기본·감정별 초상화는 액터의 **무대 설정**에서 정합니다.
- **내레이터** — `/narrate 내용`은 화면과 채팅에 내레이션을 띄우며 설정 수정 권한이 필요합니다. `/describe 내용`은 묘사를, `/note 내용`은 GM에게 알림을 보냅니다. 명령별 최소 역할은 **채팅 기능**에서 정하며, `/note`는 `/describe` 설정을 따릅니다. `/as 이름`으로 일반 채팅 별칭을 설정하고 `/as`로 해제합니다. 무대 발화자가 있으면 우선합니다.

### 이미지, 토큰, 스크린 패널

- **이미지 호버** — 토큰에 마우스를 올리고 `X`를 한 번 눌러 아트를 확대합니다. 다시 누르거나 마우스를 벗어나면 닫힙니다. 채팅 초상화와 시트·스테이터스 카드의 초상화에서도 쓸 수 있습니다. 이미지 탭에서 표시 위치·크기·지연과 토큰 아트 열람 권한을 정합니다.
- **파일 선택기** — **인터페이스**에서 미리보기와 이름·날짜·크기 정렬을 켭니다. 업로드 권한이 있으면 붙여넣거나 드롭한 이미지를 현재 폴더에 저장하고 선택합니다. 쓸 수 없는 폴더에는 오류가 표시됩니다. GM이 **파일 픽커: 현재 폴더에 이미지 업로드**를 끄면 지정 폴더(기본 `uploaded-filepicker-images`)에 저장합니다. 채팅 이미지 경로는 별도입니다.
- **토큰 설정 미리보기:** 인터페이스 탭에서 켜면 프로토타입 토큰과 씬에 배치한 토큰의 설정 창에서 이미지·크기·앵커를 격자 위에 미리 보여 줍니다. 같은 탭에서 나머지 토큰 설정 탭의 2열 배치도 선택할 수 있습니다.
- **토큰 표시:** 토큰·패널 탭에서 선택·호버·타겟 글로우, 타겟 조준선, 액터 이름의 토큰 동기화 등을 설정합니다. 배치 토큰 이름까지 동기화하는 옵션을 켜면 다음 액터 개명 시 개별 토큰의 별도 이름도 바뀔 수 있습니다.
- **스크린 패널** — **스크린 패널** 액터를 만들고 시트의 **면 추가**로 이미지를 지정하세요. 시트의 **현재 씬에 올리기**, 디렉터리 메뉴 또는 캔버스 드래그로 배치합니다. 각 면에 액터 값·텍스트·값 바를 얹거나 더블클릭으로 다음 면을 열도록 설정할 수 있습니다.
  GM 접속 중에는 관찰자 이상이 우클릭으로 면을 바꾸고, 소유자는 패널을 숨기거나 위치를 고정할 수 있습니다. GM은 같은 메뉴에서 조작권을 줍니다. **토큰화**는 기존 배치까지 토큰으로 바꾸며 면마다 토큰 설정을 지원합니다. 면 순서를 바꿔도 배치된 패널은 같은 면을 유지합니다.
- **씬 도구와 설정 창:** 인터페이스 탭에서 좌상단 레이어·도구 줄을 한 칸으로 접을 수 있습니다. 현재 선택된 칸을 클릭해 펼치거나 다시 접습니다. 씬 설정 창의 탭을 한 줄로 표시하는 옵션도 있습니다.
- **어트리뷰트 이름 도우미** — **인터페이스**에서 켠 뒤 시트나 채팅의 값에 마우스를 올리면 `system.attributes.hp.value` 같은 경로가 뜹니다. 기본 단축키 `X`로 즉시 확인하고, 필요하면 이름의 출처도 표시하세요.

#### 움직이는 토큰과 시트 초상화

1. **토큰·패널 → 타일과 토큰 애니메이션 재생**을 켭니다. 기본값은 켜짐입니다.
2. 토큰 이미지에 움직이는 GIF, WebP, APNG 또는 AVIF를 지정하세요. 동적 링에 별도 이미지를 지정했다면 링의 피사체 이미지가 재생됩니다. 타일은 각각 자동 재생과 반복을 설정할 수 있습니다.
3. 시트에서도 움직이게 하려면 초상화에 움직이는 원본 파일을 지정하세요. 시트 초상화는 캔버스 옵션을 꺼도 브라우저에서 재생됩니다. 시트를 저장해도 원본 경로가 유지됩니다.

같은 이미지 경로를 쓰는 토큰은 재생 시점과 텍스처를 공유합니다. 모두 화면 밖에 있으면 그리기를 건너뛰고, 해당 파일을 쓰는 마지막 토큰이나 타일을 지우면 프레임을 해제합니다. 서로 다른 대형 애니메이션을 많이 사용할 때는 해상도와 프레임 수를 줄이면 메모리를 아낄 수 있습니다.

캔버스에서는 서로 다른 파일을 최대 3개씩 불러옵니다. 일시적인 네트워크 오류나 서버 오류는 최대 두 번 재시도합니다. 미리 읽을 프레임의 예상 용량이 파일당 96 MiB 또는 전체 256 MiB를 넘으면 원본 해상도를 유지하고 재생 중에 다음 프레임을 읽습니다. 이 기준은 압축 파일 크기나 앱 전체 메모리 사용량과는 별개입니다.

**시트만 움직일 때**는 접속 주소를 확인하세요. 캔버스 재생에는 해당 형식을 지원하는 `ImageDecoder`가 필요합니다. 외부 플레이어는 HTTPS로 접속하세요. 일반 HTTP로 서버 IP에 접속하면 첫 프레임에서 멈출 수 있습니다.

### 전투와 시스템별 기능

- **컴뱃 트래커** — 전투원 포트레이트에 마우스를 올리면 볼 수 있는 토큰이 강조됩니다. 클릭하면 해당 위치로 이동하고, 소유한 토큰은 함께 선택됩니다. 더블클릭하면 액터 시트를 엽니다. **현재 턴 중앙 정렬**은 기본 켜짐입니다. GM은 우클릭으로 HP·숨김·사망 상태 등을 관리하며, 수치 공개 여부는 스테이터스 UI와 공유됩니다. 세로형 동적 포트레이트에는 HP를 다이얼이나 바로 표시할 수 있습니다.
- **HP 공개 범위** — GM이 **HP 비공개 시 일부 공개**를 켜면 **플레이어 소유 액터의 HP 전부 공개** 옵션이 활성화됩니다. 이 옵션은 기본으로 켜져 있어 개별적으로 숨긴 HP까지 공개합니다.
- **플레이어 턴 조작** — 이니셔티브를 쓰는 전투에서는 내 전투원의 d20 버튼으로 미설정 이니셔티브를 굴립니다. 내 차례에는 `>>`로 턴을 종료할 수 있습니다. 플레이어의 턴 종료 요청은 접속 중인 GM이 처리합니다.
- **턴 알림** — **컴뱃 트래커**에서 현재 전투원의 턴 배너와 다음 차례 표시를 설정합니다. 숨은 전투원의 익명 알림은 기본 꺼짐이며, 켜면 비소유자에게 라운드당 최대 한 번 표시됩니다.
- **DX3rd:** 액터 시트 머리말의 **스테이터스에 추가**나 토큰 메뉴의 스테이터스 버튼으로 액터를 고르면 HP·자원을 보여 주는 카드가 나타납니다. 인터페이스 탭에서 전체 표시를 켜거나 끌 수 있으며, 전투 중에는 설정에 따라 상단 컴뱃 트래커에 표시를 양보합니다.
- **D&D 5e** — 스테이터스 카드에는 HP가 표시됩니다. **인터페이스** 탭에서 기본 아이템 시트의 배경 텍스처를 없애거나, 여러 희귀도를 지원하는 시트에서 희귀도를 한 개만 고르는 메뉴를 쓸 수 있습니다. 액터·아이템 시트 설정에서는 **Tidy 5e Sheet-Classic**을 선택할 수 있습니다. 커스텀 상태는 기본 꺼짐, 커스텀 피해 유형은 기본 켜짐이며, 변경 후에는 월드를 새로고침합니다.
- **반마법장 취약성** — D&D 5e에서 GM이 켜는 실험 기능으로 Midi-QOL이 필요합니다. 취약성 특성에 `flags.world.antimagicSusceptibility`가 설정된 액터가 반마법장 시전자에게서 10피트 이내에 있으면 행동불능이 되고 범위를 벗어나면 해제됩니다. 기본값은 꺼짐입니다.
- **LANCER** — 턴 사이에는 GM이나 소유자가 트래커의 번개 버튼 또는 **활성화** 메뉴로 남은 활성화 횟수를 사용해 턴을 시작합니다. 일반 테마에서는 **인터페이스 → LANCER**에서 채팅 헤더에 화자의 유저 색을 쓸 수 있습니다. 기본 꺼짐입니다.
- **Dungeon World 등** — 공통 채팅·폰트 기능을 쓸 수 있으며, Dungeon World 채팅 카드에는 전용 외형 보정이 적용됩니다.

### 음악

**Emanim Music**은 기본 켜짐입니다. 플레이리스트 사이드바 상단의 음표를 눌러 파일을 선택하거나 드롭하세요. 플레이어도 공용 목록을 재생·정지할 수 있습니다. **이 곡만 재생**은 다른 곡을 멈추며, 삭제는 GM만 할 수 있습니다. 직접 업로드 권한이 없으면 접속 중인 GM이 필요합니다. 파일당 한도는 **음악** 탭에서 조정합니다(기본 27MB).

사이드바에서 트랙 소유자는 재생 위치를 옮길 수 있습니다. 볼륨은 별도 버튼으로 조절하며, 반복 버튼은 현재 목록의 검색·스크롤 위치를 유지합니다.

### GM과 개인 설정

- **GM 설정 전역 강제**(기본 켜짐) — 채팅 외형·무대·이미지 호버·컴뱃 트래커 등은 GM 값을 따릅니다. 아카이브와 씬 툴바 접기는 개인 설정입니다.
- **GM 폰트 설정 강제**(기본 꺼짐) — 끄면 커스텀 폰트 사용 여부와 유저 폰트는 개인값으로 돌아갑니다. 채팅 글꼴과 캔버스 글꼴 옵션은 전역 강제 설정을 따릅니다.
- **일반 환경 설정 GM 강제** — Foundry 자체의 언어·성능·접근성 등 클라이언트 설정을 통일합니다.
- **앱과 브라우저** — Foundry 앱과 웹 브라우저는 월드별 개인 설정을 따로 저장합니다. GM이 접속 환경을 바꿨다면 저장하기 전에 채팅 색상과 초상화 크기 등을 확인하세요.

다른 GM이 폰트 강제를 바꿨다면 열어 둔 설정창을 다시 열고 저장하세요. 그래야 이전 값으로 덮어쓰지 않습니다.

**GM: PC 토큰 선택 시 본인 이름으로 채팅**을 켜면 PC 토큰을 선택해도 일반 채팅에 GM 이름이 표시됩니다. 시스템 주사위 메시지에는 액터 이름이 유지됩니다.

**일반 → 충돌 모듈 가드**에서 다른 모듈과 겹치는 기능을 넘겨주거나 경고를 표시하도록 설정하세요.

새 버전 알림은 GM에게 표시됩니다. 업데이트는 Foundry의 애드온 모듈 관리에서 진행하세요.

## Font Licenses

CookieRun and Geurimilgi ship with the module. NeoDunggeunmo Pro, Mona, and Galmuri load from a CDN. License notices for the fonts listed below are
in [`font/LICENSES.txt`](font/LICENSES.txt).

- **CookieRun** (© Devsisters Corp.) – used under the official CookieRun Font License.
- **학교안심 그림일기체** (© 서울특별시교육청) – free font, redistributed under its free-use terms.
- **Neo둥근모** / **Neo둥근모 Pro** (© Eunbin Jeong / Dalgona.) – SIL Open Font License 1.1.

## Licenses

The bundled Tidy 5e Sheet-Classic layout is maintained by **EnYuri** as part of female_edition. It is a fork of the MIT-licensed Tidy 5e Sheets v12.5.5, originally created by **kgar**. The upstream source is available at [kgar/foundry-vtt-tidy-5e-sheets](https://github.com/kgar/foundry-vtt-tidy-5e-sheets). Report issues with this fork at [female_edition/issues](https://github.com/EnYuri/female_edition/issues).

## 日本語 — 使用ガイド

### インストールと初期設定

Female-cupwhiはFoundry VTT v13・v14でチャット、画面表示、戦闘、画像、音楽をまとめて設定できるモジュールです。複数のゲームシステムに対応します。UIは日本語・韓国語・英語、同梱のTidy Classicシートは韓国語・英語に対応します。

1. Foundryのアドオンモジュールのインストール画面で、[最新リリースのマニフェストURL](https://github.com/EnYuri/female_edition/releases/latest/download/module.json)を指定してインストールします。手動の場合は、`Data/modules/female_edition/module.json`となるように展開します。
2. ワールドのモジュール管理で**Female-cupwhi**を有効にして、ワールドに接続します。
3. **ゲーム設定 → モジュール設定 → Female-cupwhiの統合設定パネル**で設定を変更し、保存します。

再読み込みを求められたら、設定を保存して再読み込みしてください。更新でマニフェストが変わった場合は、GMがセットアップ画面に戻ってワールドを起動し直してください。

### フォントと画面テーマ

**一般 → フォント**でカスタムフォントを有効にし、書体を選びます。PCやモジュールの `font/` にある書体は、ユーザー（ローカル）フォントを有効にして一覧から選ぶか、名前を入力します。システムフォントの読み込みにはブラウザの許可が必要な場合があります。トークン名・カーソルや描画・マップノートへの適用も個別に設定できます。

**GMのフォント設定を強制**は既定でオフです。GMが有効にして保存すると、全員にGMのフォントの有効・無効、書体、トークン名・キャンバスへの適用設定が反映されます。プレイヤー側では変更できません。システムフォントは各自の端末にもインストールしてください。

**一般 → レトロテーマ**はウィンドウとUIを角張ったピクセル風の外観に変更します。フォントとテーマはそれぞれ独立して切り替えられます。

### チャット

- **Markdownと編集** — **チャット機能**で有効にすると `**太字**` などの書式を使えます。編集権限のあるメッセージの鉛筆かメニューからMarkdown・HTML原文を編集します。`Enter` で保存、`Shift+Enter` で改行、`Esc` でキャンセル。v14で貼り付け元の書式を残すには、同じタブで書式除去をオフにします（既定はオン）。
- **連続メッセージの結合:** 同じ話者の連続メッセージをまとめて表示します。トークン・アクター・プレイヤーのどれを基準にするか、ダイスやチャットカードを含めるか、名前とポートレートをどう表示するかを設定できます。
- **ポートレートと外観:** ポートレートタブでサイズ・形状・表示対象を、チャット外観タブで背景テクスチャ、ユーザーカラー、文字サイズ、間隔などを調整します。アイテムカードのアイコンは既定でトリミングされます。オフにすると縦長のアイコンも全体が表示されます。
- **システムメッセージの色** — **チャット外観**では通常のチャットの着色をオフにしたまま、システムメッセージにだけGMの色を使えます。ナレーターのコマンドとラウンド表示は対象外です。
- **画像の送信** — チャット入力欄に画像を貼り付けるかドロップして送信します。アップロードボタンは入力欄またはチャット操作メニューにあります。サーバー上の画像は `!ci|画像/パス.webp!` で挿入でき、チャット内の画像はクリックで拡大します。直接アップロードする権限がなければ接続中のGMを経由し、失敗時はメッセージに埋め込む場合があります。
- **入力中表示とチャット整理** — **チャット機能**で入力中の表示と画面に残すメッセージ数を設定します。過去のメッセージはワールドに残ります。

### チャットアーカイブ

1. チャットコントロールのメニューからチャットログのPDF/HTMLエクスポートを選びます。
2. 全ログまたは範囲を選びます。番号は、自分に見えるメッセージにささやきの除外設定を適用した後、古い順に1から数えます。
3. ブラウザでは開いたアーカイブからHTML保存または印刷/PDFを選びます。FoundryデスクトップアプリではHTMLを保存し、ChromeまたはEdgeで開いてPDFに印刷してください。

**アーカイブ**で画像・フォントの埋め込み、PDFの画質、ささやきの除外を設定します。GMがささやきを含めると、GMに見える非公開の会話も保存される場合があります。 Firefoxで保存したPDFが大きすぎる場合は、ChromeかEdgeで印刷してみてください。

### ステージチャットとナレーター

- **ステージチャット** — アクターシートのヘッダーかディレクトリのメニューからキャラクターを追加します。チャットでステージの話者を選ぶと、台詞とポートレートが表示されます。表情の変更、過去の台詞の呼び出し、台詞欄を閉じる操作ができます。表示名と通常・表情別の画像はアクターのステージ設定で指定します。

- **ナレーター** — `/narrate 本文` は画面とチャットにナレーションを表示し、設定変更権限が必要です。`/describe 本文` は描写を、`/note 本文` はGMへの通知を送ります。最低ロールはコマンドごとに**チャット機能**で設定し、`/note` は `/describe` の設定を使います。`/as 名前` で通常チャットの別名を指定し、`/as` で解除します。ステージの話者が選択されていればそちらが優先されます。

### 画像、トークン、スクリーンパネル

- **画像ホバー** — トークンにカーソルを合わせて `X` を一度押すと画像が拡大されます。もう一度押すかカーソルを外すと閉じます。チャット、シート、ステータスカードのポートレートでも使えます。画像タブで位置、サイズ、表示までの時間、トークン画像の閲覧権限を設定します。
- **ファイルピッカー** — **インターフェース**でプレビューと名前・日付・サイズ順の並べ替えを有効にします。アップロード権限があれば、貼り付け・ドロップした画像を現在のフォルダに保存して選択します。書き込み不可ならエラーが表示されます。GMが現在のフォルダへのアップロードをオフにすると、指定先（既定 `uploaded-filepicker-images`）に保存します。チャット画像の保存先は別です。
- **トークン設定プレビュー:** インターフェースタブで有効にすると、プロトタイプトークンとシーンに配置済みのトークンの設定画面で画像・サイズ・アンカーをグリッド上にプレビューできます。ほかのトークン設定タブを2列にするオプションもあります。
- **トークン表示:** トークン・パネルタブで選択・ホバー・ターゲットのグロー、照準線、アクター名との同期を設定します。配置済みトークン名の同期も有効にすると、次回のアクター名変更時に個別のトークン名も変更される場合があります。
- **スクリーンパネル** — スクリーンパネル型のアクターを作り、シートで面ごとに画像を指定します。シート、ディレクトリのメニュー、またはキャンバスへのドラッグで配置します。各面にアクターの値・テキスト・値バーを重ねられ、ダブルクリックで次の面に進む設定もあります。
  GMがオンラインなら閲覧者（Observer）以上は右クリックで面を切り替えられ、所有者は表示・非表示や位置固定も変更できます。GMは同じメニューから操作権限を付与できます。トークン化は配置済みのパネルにも適用され、面ごとにトークン設定を持てます。 面を並べ替えても配置済みのパネルは同じ面を表示します。
- **シーンツールと設定:** インターフェースタブで左上のレイヤー・ツールバーを折りたためます。選択中のボタンをクリックして展開・折りたたみを切り替えます。シーン設定のタブを1行に表示するオプションもあります。
- **属性パスのヘルパー** — **インターフェース**で有効にし、シートやチャットの値にカーソルを合わせると `system.attributes.hp.value` などのパスが表示されます。既定キー `X` で即時表示でき、名前の取得元も併記できます。

#### トークンとシートのポートレートを動かす

1. **トークン・パネル → タイルとトークンのアニメーション再生**をオンにします（既定でオン）。
2. トークン画像にアニメーション GIF、WebP、APNG、AVIF を指定します。動的リングに別の被写体画像を指定した場合はその画像を再生します。タイルの自動再生とループは個別に設定できます。
3. シートでも動かすにはポートレートに元のアニメーション画像を指定します。キャンバスの設定をオフにしてもブラウザーで再生され、保存時も元のパスが維持されます。

同じ画像パスのトークンは同期して再生し、テクスチャを共有します。すべて画面外にある間は描画を省略し、同じ画像を使う最後のトークンやタイルを削除するとフレームを解放します。異なる大きな画像を多数使う場合は、解像度やフレーム数を下げるとメモリを節約できます。

キャンバスでは最大3ファイルを同時に読み込みます。ネットワークやサーバーの一時的なエラーには最大2回再試行します。フレームの事前読み込みに必要な推定容量が1ファイルあたり96 MiBまたは合計256 MiBを超えると、元の解像度を保ったまま再生中に次のフレームを読み込みます。この基準は圧縮ファイルのサイズやアプリ全体のメモリ使用量には適用されません。

**シートだけが動く場合**は接続先を確認してください。キャンバスでの再生には対象形式を扱える `ImageDecoder` が必要です。外部からは HTTPS で接続してください。サーバーの IP アドレスに HTTP で接続すると、最初のフレームで止まることがあります。

### 戦闘とシステム固有の機能

- **コンバットトラッカー** — ポートレートにカーソルを合わせると、見えているトークンが強調されます。クリックするとその位置へ移動し、所有トークンなら同時に選択します。ダブルクリックでアクターシートを開きます。現在の手番を中央に表示する設定は既定でオンです。GMは右クリックでHP、非表示、死亡状態などを管理できます。数値の公開設定はステータスUIと共通です。縦型の動的ポートレートにはHPをダイヤルまたはバーで表示できます。
- **HPの公開範囲** — GMが **HP非公開時に一部公開** をオンにすると、**プレイヤー所有のアクターのHPをすべて公開** が使えます。後者は既定でオンで、個別に非公開にしたHPも表示します。
- **プレイヤーの手番操作** — イニシアチブを使う戦闘では、自分の戦闘員のd20ボタンで未設定のイニシアチブをロールできます。自分の手番で `>>` を押すと、接続中のGMを通じて手番を終了します。
- **ターン通知** — コンバットトラッカーの設定で、現在の戦闘員のバナーと次の手番の表示を切り替えます。非表示の戦闘員の匿名通知は既定でオフです。有効にすると、その戦闘員の所有者以外に1ラウンド最大1回表示します。
- **DX3rd:** アクターシートのヘッダーやトークンメニューからステータスに追加すると、HP・リソースのカードを表示します。インターフェースタブで表示を切り替えられ、戦闘中は設定に応じて上部トラッカーに表示を譲ります。
- **D&D 5e** — ステータスカードにはHPを表示します。インターフェースタブでは標準アイテムシートの背景テクスチャを消したり、複数のレアリティに対応するシートを単一選択に切り替えたりできます。アクター・アイテムのシート設定では **Tidy 5e Sheet-Classic** を選べます。カスタム状態は既定でオフ、カスタムダメージ種別は既定でオンです。変更後はワールドを再読み込みしてください。
- **アンティマジックへの脆弱性** — D&D 5eのGM向け実験機能です（既定でオフ）。Midi-QOL が必要です。特徴に `flags.world.antimagicSusceptibility` が設定されたアクターは反魔法フィールドの術者から10フィート以内で無力状態になり、範囲を出ると解除されます。
- **LANCER** — 手番と手番の間に、GMまたは所有者が稲妻ボタンか「アクティベート」を選ぶと、残りのアクティベーションを1回使って手番が始まります。通常テーマではインターフェースタブのLANCER設定でチャット見出しを発言者のユーザーカラーにできます。既定はオフです。
- **Dungeon Worldなど** — 共通のチャット・フォント機能を利用できます。Dungeon Worldのチャットカードには専用の外観調整があります。

### 音楽

**Emanim Music** は既定でオンです。プレイリスト上部の音符ボタンを押し、ファイルを選ぶかドロップして共有リストに追加します。プレイヤーも再生・停止でき、「この曲のみ再生」はほかの曲を停止します。削除はGMのみ。直接アップロードする権限がなければ接続中のGMが必要です。容量の上限は音楽タブで変更できます（既定は1ファイル27 MB）。

サイドバーではトラックの所有者が再生位置を変更できます。音量は別のボタンで調整し、リピートを切り替えても検索やスクロールの位置は維持されます。

### GM設定と個人設定

- **GM設定の全体強制**（既定オン）— チャット外観、ステージ、画像ホバー、コンバットトラッカーなどにGMの設定を適用します。アーカイブとシーンツールバーの折りたたみは個人設定です。
- **GMのフォント設定を強制**（既定オフ）— 解除すると、カスタムフォントの有効・無効とユーザーフォントは個人設定に戻ります。チャットの書体とキャンバスへの適用は全体強制の設定に従います。
- **Foundry本体の設定** — 言語・パフォーマンス・アクセシビリティなどの強制は別途設定します。
- **アプリとブラウザー** — Foundryアプリとブラウザーはワールドごとの個人設定を別々に保存します。GMは接続環境を切り替えたら、保存前にチャットの色やポートレートのサイズを確認してください。

設定画面を開いている間に別のGMがフォント強制を変更したら、古い値で上書きしないよう、画面を開き直してから保存してください。

GM本人の名前で発言する設定を有効にすると、PCトークンを選択しても通常チャットにはGM名が表示されます。システムのダイスロールにはアクター名が残ります。

**一般 → 競合モジュールガード**で、重複機能の引き継ぎや警告を設定します。新バージョンの通知はGMに届きます。更新はFoundryのアドオンモジュール管理から行ってください。

## English — User Guide

### Installation and First Setup

Female-cupwhi adds chat, display, combat, image, and music controls to Foundry VTT v13 and v14 across multiple game systems. The interface supports English, Korean, and Japanese. The bundled Tidy Classic sheets include English and Korean translations.

1. In Foundry’s **Install Module** dialog, enter the [latest release manifest URL](https://github.com/EnYuri/female_edition/releases/latest/download/module.json). For manual installs, place the manifest at `Data/modules/female_edition/module.json`.
2. Enable **Female-cupwhi** in your world's **Manage Modules** dialog and enter the world.
3. Open **Game Settings → Module Settings → Female-cupwhi's unified settings panel**. Adjust your settings and save.

If prompted, reload after saving your settings. When an update changes the module manifest, the GM must return to Setup and relaunch the world.

### Fonts and Display Theme

Under **General → Fonts**, enable custom fonts and choose a typeface. For fonts on your device or in the module’s `font/` folder, enable user/local fonts, then select a font or enter its family name. Your browser may request permission to list system fonts. You can set font use separately for token names and cursors, and for drawings and map notes.

**Enforce GM font settings** is off by default. Enable it and save to apply the GM’s font toggle, typeface, and token label and canvas font settings to every player. These fields become read-only for players. To display a system font, each player needs it installed.

**General → Retro Theme** gives windows and UI a square, pixel-style appearance. Fonts and the theme can be enabled independently.

### Chat

- **Markdown and editing** — Enable both in **Chat features** to use formatting such as `**bold**`. Use the pencil or message menu to edit Markdown or HTML on messages you can edit. `Enter` saves, `Shift+Enter` adds a line, and `Esc` cancels. In v14, turn off plain-text paste in the same tab to keep pasted formatting.
- **Consecutive message merging:** Group consecutive messages from the same speaker. Choose token, actor, or player as the grouping basis, whether to include rolls and chat cards, and how names and portraits appear.
- **Portraits and appearance** — Set portrait size, shape, and eligible messages in **Portraits**. Use **Chat appearance** for textures, user colors, text size, and spacing. Item card icons are cropped by default. Disable cropping to show the full icon.
- **System message color** — In **Chat appearance**, you can tint system messages with the active GM’s color even when player tinting is off. Narrator commands and round markers are excluded.
- **Sending images** — Paste or drop an image into chat, or use the upload button in the input area or chat controls menu. Insert a server image with `!ci|image/path.webp!`. Click a posted image to enlarge it. Uploads without direct permission go through an online GM. If that fails, the message may contain the image itself.
- **Typing and chat history** — In **Chat features**, toggle typing indicators and limit how many messages stay on screen. Older messages remain in the world history.

### Saving Chat Archives

1. Choose the PDF/HTML chat export action from the chat controls menu.
2. Select the entire log or a range. Message 1 is the oldest message visible to you after applying your whisper filter.
3. In a web browser, choose HTML save or Print/PDF in the archive window. In the Foundry desktop app, save the HTML archive, open it in Chrome or Edge, and print it to PDF.

In **Archive**, choose whether to embed images and fonts, set PDF image quality, and filter whispers. A GM who includes whispers may export private conversations visible to them. If Firefox produces a large PDF, try printing from Chrome or Edge.

### Stage Chat and Narrator

- **Stage chat** — Add a character from the actor sheet header or directory menu. Choose a stage speaker in chat to show their lines with a portrait. Use the stage controls to change expressions, recall dialogue, or close the dialogue box. Set the display name, default portrait, and expression images in the actor’s stage settings.

- **Narrator** — `/narrate text` shows cinematic narration on screen and in chat. It requires permission to modify settings. `/describe text` posts a description. `/note text` notifies the GM. Set minimum roles in **Chat features**. `/note` uses the `/describe` role. Use `/as name` to set a chat alias and `/as` to clear it. A selected stage speaker takes priority.

### Images, Tokens, and Screen Panels

- **Image hover** — Hover over a token and press `X` once to enlarge its art. Press `X` again or move the pointer away to close it. This also works on portraits in chat, sheets, and status cards. The Images tab controls placement, size, delay, and the permission needed to view token art.
- **File picker** — Enable previews and sorting by name, date, or size in **Interface**. With upload permission, pasting or dropping an image saves it in the current folder and selects it. Read-only folders show an error. If the GM turns off **Upload images to current folder**, uploads go to the configured folder (default `uploaded-filepicker-images`). Chat images use a separate path.
- **Token configuration preview:** Enable this in the interface tab to preview the image, size, and anchor of a prototype or placed token on a grid. A two-column layout for other token configuration tabs is also available.
- **Token display:** Configure selection/hover/target glow, targeting lines, and actor-name synchronization in the tokens/panels tab. Enabling synchronization for placed token names may replace individual token names when the actor is next renamed.
- **Screen panels** — Create a screen panel actor and assign an image to each face. Place it from the sheet or directory menu, or drag it onto the canvas. Faces support linked actor values, text, and value bars. Enable double-click in the sheet to cycle faces.
  With a GM online, players with Observer access or higher can right-click to switch faces. Owners can also show, hide, or lock the panel. GMs grant control from the same menu. Tokenizing converts existing placements too and enables per-face token settings. Reordering faces preserves the face shown on each placed panel.
- **Scene tools and configuration:** Collapse the upper-left layer/tool controls from the interface tab, then click the selected control to expand or collapse them. An option also keeps scene configuration tabs on one line.
- **Attribute path helper** — Enable it in **Interface** and hover over a sheet or chat value to see its path, such as `system.attributes.hp.value`. Press the default shortcut `X` to skip the delay. You can also show the source of the name.

#### Animated tokens and sheet portraits

1. Turn on **Token & panel → Play animated tile and token images**. It is on by default.
2. Choose an animated GIF, WebP, APNG or AVIF as the token image. A separate dynamic ring subject takes precedence. Tiles have individual autoplay and loop controls.
3. To animate the sheet too, select the animated file as the actor portrait. The browser plays the original even when canvas animation is off. Saving the sheet preserves the image path.

Tokens using the same image path play in sync and share one texture. Drawing pauses when all copies are offscreen. Removing the last token or tile using the file releases its frames. When using many different animations, lower their resolution or frame count to reduce memory use.

The canvas loads up to three files at a time and retries temporary network or server failures twice. If preloading frames would exceed an estimated 96 MiB per file or 256 MiB in total, the player decodes frames during playback at the original resolution. These thresholds apply only to preloaded frames. Compressed files, browser memory and GPU textures are separate.

**If only the sheet animates**, check the connection. Canvas playback requires `ImageDecoder` support for the file format. Remote players should connect over HTTPS. Plain HTTP connections to a server IP can leave the token on its first frame.

### Combat and System-Specific Features

- **Combat tracker** — Hover over a portrait to highlight its visible token. Click to pan to it and select it if you own it. Double-click to open the actor sheet. The tracker centers the current turn by default. GMs can right-click to manage HP, visibility, and defeated status. Number visibility is shared with the status UI. Vertical dynamic portraits can show HP as a dial or a bar.
- **HP visibility** — Enabling **Partial reveal when HP is hidden** also enables the GM option **Show full HP for player-owned actors**. This second option defaults to on and overrides individual HP hiding.
- **Player turn controls** — In initiative-based combat, use the d20 button on a combatant you own to roll an unset initiative. On your turn, press `>>` to end it through an online GM.
- **Turn notices** — In **Combat tracker**, enable the current combatant’s turn banner and optionally show who goes next. Anonymous notices for hidden combatants are off by default. When enabled, non-owners see at most one per round.
- **DX3rd:** Add an actor to the status display through its sheet header or token menu to show an HP/resource card. Toggle the display in the interface tab; during combat it can yield to the top tracker according to your settings.
- **D&D 5e** — Status cards show HP. In the Interface tab you can remove textures from the default item sheet or switch its multi-rarity field to a single-choice menu. Choose **Tidy 5e Sheet-Classic** in the actor or item sheet configuration to use the bundled sheets. Custom conditions default to off and custom damage types to on. Reload the world after changing either setting.
- **Antimagic susceptibility** — This experimental D&D 5e GM setting requires Midi-QOL and defaults to off. An actor with a feature carrying the `flags.world.antimagicSusceptibility` flag becomes incapacitated within 10 feet of an Antimagic Field caster. Leaving the area removes the effect.
- **LANCER** — Between turns, the GM or owner can use the lightning button or **Activate** to spend a remaining activation and start that combatant’s turn. With the standard theme, **Interface → LANCER** can color chat headers with the speaker’s user color. This option is off by default.
- **Dungeon World and other systems** — Shared chat and font features work across systems. Dungeon World chat cards also have system-specific styling.

### Music

**Emanim Music** is on by default. Click the music note in the playlist sidebar header, then choose or drop files to add them to the shared playlist. Players can play and stop tracks. **Play only this track** stops the others. Only GMs can delete tracks. Uploading without direct permission requires an online GM. Set the file size limit in **Music** (default 27 MB per file).

In the sidebar, track owners can drag the seek slider. Volume has its own control. Toggling repeat preserves the current search and scroll position.

### GM and Personal Settings

- **GM settings global enforcement** (on by default) applies GM preferences for chat appearance, stage chat, image hover, the combat tracker, and more. Archive and toolbar collapse settings stay personal.
- **Enforce GM font settings** (off by default) works independently. Turning it off restores personal custom font toggles and user fonts. Chat font presets and canvas font options follow global enforcement.
- **Foundry client settings** have a separate enforcement option for language, performance, accessibility, and other core preferences.
- **App and browser** — The Foundry app and web browser store per-world preferences separately. When switching clients as GM, check settings such as chat colors and portrait size before saving.

If another GM changes font enforcement, reopen your settings before saving to avoid overwriting their change.

Enable the GM speak-as-self option to show the GM’s name in chat while a player character’s token is selected. System rolls keep the actor’s name.

Use **General → Conflict Module Guard** to hand overlapping features to another module or show a warning. GMs receive new version alerts. Install updates through Foundry’s add-on module manager.
