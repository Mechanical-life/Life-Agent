// api 命名空间词典（15 语全集；en 为基准形状，zh/en 双基准，其余 13 语逐键对齐）。
// 由 T-27 词典层统一维护：页面代码只经 src/i18n.js 的 pick('api', lang) 取词，不在本文件外散写文案。
export default {
 "zh": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "BotWork 本体（协议服务器）对外的 HTTP＋SSE 接口。这里查它在本机的运行状态，完整接口清单在文档站的 API 参考。",
  "statusT": "本机运行时状态",
  "upPill": "运行中",
  "downPill": "未检测到",
  "upBody": "本站已连通同机运行的 BotWork 进程，健康检查通过。",
  "downBody": "本站没有探到正在运行的 BotWork 进程。BotWork 运行时通常装在你自己的设备上——不在这台服务器上运行属于正常情况，不代表产品不可用。",
  "protoL": "协议版本",
  "sessionsL": "当前会话数",
  "checkedL": "探测时间",
  "startT": "在这台机器上启动它",
  "startBody": "解压 botwork.zip 后，在包目录里配好环境（见文档的「配置供应商」）并拉起进程：",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "入口与形态",
  "entry": [
   "基址就是运行时自己的地址：默认 http://127.0.0.1:8787，AF_HOST / AF_PORT 可改；客户端形态下它跑在你自己的设备上。",
   "接口分六组：健康与会话、运行与事件（SSE）、中断（审批）、目录与插件、记忆只读面、上传与浏览器活卡。全量清单与参数形状在 API 参考里逐端点列明。",
   "本站只做只读探活：每 10 秒最多真探一次，探的是与本站同机的那个进程；探不到只影响这张状态卡，不影响任何站的功能。"
  ],
  "authT": "鉴权说明（请认真读）",
  "auth": [
   "当前构建的协议 API 没有内置令牌鉴权，调用方身份由宿主装配固定。它的设计前提是只在本机回环地址或可信内网里访问——请不要把 8787 端口裸露到公网。",
   "供应商的 API key 只写在运行时进程的环境变量里，永不经过这套 API 传输，也不会出现在任何页面上。",
   "确实需要跨网络访问时，自行在运行时前面加一层带鉴权的反向代理（例如带访问控制的 nginx），鉴权强度由你的部署负责。"
  ],
  "docsBtn": "打开 API 参考",
  "guideBtn": "先看使用文档"
 },
 "en": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "The BotWork runtime (protocol server) exposes an HTTP + SSE API. Check its local status here; the full endpoint list lives in the Docs API reference.",
  "statusT": "Local runtime status",
  "upPill": "Running",
  "downPill": "Not detected",
  "upBody": "This site reached a BotWork process on the same machine; the health check passed.",
  "downBody": "No running BotWork process was detected from this site. The BotWork runtime usually lives on your own device — not running on this server is normal and does not mean the product is unavailable.",
  "protoL": "Protocol",
  "sessionsL": "Sessions",
  "checkedL": "Checked at",
  "startT": "Start it on this machine",
  "startBody": "Unpack botwork.zip, set the environment in the package directory (see “Configure a provider” in the guide), and launch:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "Entry points & shape",
  "entry": [
   "The base URL is the runtime’s own address: http://127.0.0.1:8787 by default (AF_HOST / AF_PORT change it). In the client form it runs on your own device.",
   "Endpoints come in six groups: health & sessions, runs & events (SSE), interrupts (approvals), catalog & plugins, the read-only memory face, uploads & the browser live card. The API reference lists every endpoint with parameters and shapes.",
   "This page only probes, read-only: at most one real probe per 10 seconds, against the process on the same machine as this site. Failing to reach it only affects this status card."
  ],
  "authT": "Authentication (read this)",
  "auth": [
   "The protocol API in the current build has no built-in token authentication; the caller identity is fixed by the host assembly. It is designed to be reached on loopback or a trusted LAN only — do not expose port 8787 directly to the internet.",
   "Provider API keys live only in the runtime process’s environment variables. They never travel through this API and never appear on any page.",
   "If you truly need network access, put your own authenticated reverse proxy in front of the runtime; the strength of that authentication is your deployment’s responsibility."
  ],
  "docsBtn": "Open the API reference",
  "guideBtn": "Read the user guide first"
 },
 "tw": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "BotWork 執行環境（通訊協定伺服器）提供 HTTP + SSE API。在此查看其本機狀態；完整的端點清單位於文件 API 參考中。",
  "statusT": "本機執行環境狀態",
  "upPill": "執行中",
  "downPill": "未偵測到",
  "upBody": "本站已連通同一台機器上的 BotWork 程序；健康檢查通過。",
  "downBody": "從本站未偵測到正在執行的 BotWork 程序。BotWork 執行環境通常位於你自己的裝置上 — 未在此伺服器上執行是正常情況，不代表產品無法使用。",
  "protoL": "通訊協定",
  "sessionsL": "工作階段",
  "checkedL": "檢查時間",
  "startT": "在這台機器上啟動它",
  "startBody": "解開 botwork.zip，在安裝包目錄中設定環境（參見指南中的「設定供應商」），然後啟動：",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "入口點與形態",
  "entry": [
   "基底 URL 是執行環境自己的位址：預設為 http://127.0.0.1:8787（可由 AF_HOST / AF_PORT 變更）。在用戶端形態下，它在你自己的裝置上執行。",
   "端點分為六組：健康與工作階段、執行與事件（SSE）、中斷（核准）、目錄與外掛程式、唯讀記憶介面、上傳與瀏覽器即時卡片。API 參考會逐一列出每個端點的參數與形態。",
   "本頁僅進行唯讀探測：每 10 秒最多進行一次真實探測，探測對象為與本站同一台機器上的程序。無法連通只會影響這張狀態卡。"
  ],
  "authT": "身分驗證（請詳讀）",
  "auth": [
   "目前版本的通訊協定 API 沒有內建權杖身分驗證；呼叫者身分由主機組裝固定。它設計為僅能透過 loopback 或受信任的區域網路存取 — 請勿將連接埠 8787 直接暴露在網際網路上。",
   "供應商 API 金鑰僅存在於執行環境程序的環境變數中。它們絕不會透過此 API 傳輸，也不會出現在任何頁面上。",
   "如果你確實需要網路存取，請在執行環境前方放置你自己的已驗證反向代理；該身分驗證的強度由你的部署負責。"
  ],
  "docsBtn": "開啟 API 參考",
  "guideBtn": "先閱讀使用指南"
 },
 "ja": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "BotWork ランタイム（プロトコルサーバー）は HTTP + SSE API を公開しています。ここでローカルの状態を確認できます。エンドポイントの完全なリストはドキュメントの API リファレンスにあります。",
  "statusT": "ローカルランタイム状態",
  "upPill": "実行中",
  "downPill": "検出されませんでした",
  "upBody": "このサイトは同一マシン上の BotWork プロセスに到達し、ヘルスチェックに合格しました。",
  "downBody": "このサイトからは実行中の BotWork プロセスが検出されませんでした。BotWork ランタイムは通常あなた自身のデバイス上にあります。このサーバーで実行されていないのは正常であり、製品が利用できないという意味ではありません。",
  "protoL": "プロトコル",
  "sessionsL": "セッション",
  "checkedL": "確認日時",
  "startT": "このマシンで起動する",
  "startBody": "botwork.zip を解凍し、パッケージディレクトリで環境を設定して（ガイドの「プロバイダーを設定する」を参照）、起動してください：",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "入口と形式",
  "entry": [
   "ベース URL はランタイム自体のアドレスです：デフォルトは http://127.0.0.1:8787 です（AF_HOST / AF_PORT で変更可能）。クライアント形態では、あなた自身のデバイス上で動作します。",
   "エンドポイントは6つのグループに分かれます：ヘルスとセッション、実行とイベント（SSE）、割り込み（承認）、カタログとプラグイン、読み取り専用のメモリ面、アップロードとブラウザライブカード。API リファレンスには、パラメーターと形式とともにすべてのエンドポイントが記載されています。",
   "このページは読み取り専用のプローブのみを行います：10秒に最大1回の実プローブで、対象はこのサイトと同一マシン上のプロセスです。到達できない場合でも、影響するのはこの状態カードだけです。"
  ],
  "authT": "認証（お読みください）",
  "auth": [
   "現在のビルドのプロトコル API には、組み込みのトークン認証がありません。呼び出し元の ID はホストの組み立てによって固定されます。ループバックまたは信頼できる LAN からのみ到達できるよう設計されています。ポート8787をインターネットに直接公開しないでください。",
   "プロバイダーの API キーは、ランタイムプロセスの環境変数の中にのみ存在します。この API を経由することは決してなく、どのページにも表示されません。",
   "本当にネットワークアクセスが必要な場合は、ランタイムの前に認証付きのリバースプロキシを自前で置いてください。その認証の強度は、あなたのデプロイの責任です。"
  ],
  "docsBtn": "API リファレンスを開く",
  "guideBtn": "まずユーザーガイドを読む"
 },
 "ko": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "BotWork 런타임(프로토콜 서버)은 HTTP + SSE API를 제공합니다. 이곳에서 로컬 상태를 확인하세요. 전체 엔드포인트 목록은 문서의 API 참조에 있습니다.",
  "statusT": "로컬 런타임 상태",
  "upPill": "실행 중",
  "downPill": "감지되지 않음",
  "upBody": "이 사이트가 동일한 머신에서 실행 중인 BotWork 프로세스에 도달했으며, 상태 검사를 통과했습니다.",
  "downBody": "이 사이트에서 실행 중인 BotWork 프로세스가 감지되지 않았습니다. BotWork 런타임은 보통 여러분의 기기에 있습니다 — 이 서버에서 실행되지 않는 것은 정상이며, 제품을 사용할 수 없다는 뜻이 아닙니다.",
  "protoL": "프로토콜",
  "sessionsL": "세션",
  "checkedL": "확인 시각",
  "startT": "이 머신에서 시작하기",
  "startBody": "botwork.zip의 압축을 풀고, 패키지 디렉터리에서 환경을 설정한 뒤(가이드의 “공급업체 구성” 참조) 다음을 실행하세요:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "진입점 및 형태",
  "entry": [
   "기본 URL은 런타임 자체의 주소입니다: 기본값은 http://127.0.0.1:8787입니다(AF_HOST / AF_PORT로 변경 가능). 클라이언트 형태에서는 여러분의 기기에서 실행됩니다.",
   "엔드포인트는 여섯 그룹으로 나뉩니다: 상태 및 세션, 실행 및 이벤트(SSE), 인터럽트(승인), 카탈로그 및 플러그인, 읽기 전용 메모리 화면, 업로드 및 브라우저 라이브 카드입니다. API 참조에는 모든 엔드포인트와 매개변수, 형태가 나열되어 있습니다.",
   "이 페이지는 읽기 전용으로만 프로브합니다: 10초에 최대 한 번의 실제 프로브를 수행하며, 이 사이트와 동일한 머신의 프로세스를 대상으로 합니다. 연결에 실패하더라도 이 상태 카드에만 영향을 줍니다."
  ],
  "authT": "인증 (꼭 읽어 주세요)",
  "auth": [
   "현재 빌드의 프로토콜 API에는 내장 토큰 인증이 없습니다. 호출자 신원은 호스트 어셈블리에 의해 고정됩니다. 루프백 또는 신뢰할 수 있는 LAN에서만 접근하도록 설계되었습니다 — 8787 포트를 인터넷에 직접 노출하지 마세요.",
   "제공업체 API 키는 런타임 프로세스의 환경 변수에만 존재합니다. 이 API를 통해 전송되지 않으며 어떤 페이지에도 표시되지 않습니다.",
   "네트워크 접근이 꼭 필요하다면, 런타임 앞에 인증된 리버스 프록시를 직접 두세요. 해당 인증의 강도는 배포 책임입니다."
  ],
  "docsBtn": "API 참조 열기",
  "guideBtn": "먼저 사용자 가이드 읽기"
 },
 "es": {
  "t": "API · Bot Work",
  "h": "API de BotWork",
  "sub": "El entorno de ejecución de BotWork (servidor de protocolo) expone una API HTTP + SSE. Consulta su estado local aquí; la lista completa de endpoints está en la referencia de API de Docs.",
  "statusT": "Estado del entorno de ejecución local",
  "upPill": "En ejecución",
  "downPill": "No detectado",
  "upBody": "Este sitio alcanzó un proceso de BotWork en la misma máquina; la comprobación de estado se superó.",
  "downBody": "No se detectó ningún proceso de BotWork en ejecución desde este sitio. El entorno de ejecución de BotWork suele vivir en tu propio dispositivo — que no se ejecute en este servidor es normal y no significa que el producto no esté disponible.",
  "protoL": "Protocolo",
  "sessionsL": "Sesiones",
  "checkedL": "Comprobado a las",
  "startT": "Iniciarlo en esta máquina",
  "startBody": "Descomprime botwork.zip, configura el entorno en el directorio del paquete (consulta “Configurar un proveedor” en la guía) y lanza:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "Puntos de entrada y forma",
  "entry": [
   "La URL base es la dirección del propio entorno de ejecución: http://127.0.0.1:8787 por defecto (AF_HOST / AF_PORT lo cambian). En la forma de cliente se ejecuta en tu propio dispositivo.",
   "Los endpoints se dividen en seis grupos: estado y sesiones, ejecuciones y eventos (SSE), interrupciones (aprobaciones), catálogo y plugins, la interfaz de memoria de solo lectura, cargas y la tarjeta en vivo del navegador. La referencia de API enumera cada endpoint con parámetros y formas.",
   "Esta página solo sondea, en modo de solo lectura: como máximo un sondeo real cada 10 segundos, contra el proceso en la misma máquina que este sitio. No alcanzarlo solo afecta a esta tarjeta de estado."
  ],
  "authT": "Autenticación (lee esto)",
  "auth": [
   "La API de protocolo en la compilación actual no tiene autenticación por token integrada; la identidad del llamante la fija el ensamblado anfitrión. Está diseñada para alcanzarse solo en loopback o en una LAN de confianza — no expongas el puerto 8787 directamente a internet.",
   "Las claves de API de proveedores viven solo en las variables de entorno del proceso del entorno de ejecución. Nunca viajan a través de esta API y nunca aparecen en ninguna página.",
   "Si realmente necesitas acceso por red, coloca tu propio proxy inverso autenticado delante del entorno de ejecución; la solidez de esa autenticación es responsabilidad de tu implementación."
  ],
  "docsBtn": "Abrir la referencia de API",
  "guideBtn": "Leer primero la guía del usuario"
 },
 "fr": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "Le runtime BotWork (serveur de protocole) expose une API HTTP + SSE. Vérifiez son état local ici ; la liste complète des endpoints se trouve dans la référence API des Docs.",
  "statusT": "État local du runtime",
  "upPill": "En cours d’exécution",
  "downPill": "Non détecté",
  "upBody": "Ce site a atteint un processus BotWork sur la même machine ; le contrôle de santé a réussi.",
  "downBody": "Aucun processus BotWork en cours d’exécution n’a été détecté depuis ce site. Le runtime BotWork vit généralement sur votre propre appareil — ne pas fonctionner sur ce serveur est normal et ne signifie pas que le produit est indisponible.",
  "protoL": "Protocole",
  "sessionsL": "Sessions",
  "checkedL": "Vérifié à",
  "startT": "Démarrez-le sur cette machine",
  "startBody": "Décompressez botwork.zip, définissez l’environnement dans le répertoire du package (voir « Configurer un fournisseur » dans le guide), et lancez :",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "Points d’entrée et forme",
  "entry": [
   "L’URL de base est l’adresse propre du runtime : http://127.0.0.1:8787 par défaut (AF_HOST / AF_PORT la modifient). Sous forme client, il fonctionne sur votre propre appareil.",
   "Les endpoints se répartissent en six groupes : santé et sessions, exécutions et événements (SSE), interruptions (approbations), catalogue et plugins, face mémoire en lecture seule, téléversements et carte en direct du navigateur. La référence API liste chaque endpoint avec ses paramètres et ses formes.",
   "Cette page ne fait que sonder, en lecture seule : au plus une vraie sonde toutes les 10 secondes, contre le processus sur la même machine que ce site. Ne pas l’atteindre n’affecte que cette carte d’état."
  ],
  "authT": "Authentification (lisez ceci)",
  "auth": [
   "L’API de protocole de la version actuelle n’a pas d’authentification par jeton intégrée ; l’identité de l’appelant est fixée par l’assemblage hôte. Elle est conçue pour être atteinte uniquement sur loopback ou un LAN de confiance — n’exposez pas le port 8787 directement sur Internet.",
   "Les clés API des fournisseurs vivent uniquement dans les variables d’environnement du processus du runtime. Elles ne transitent jamais par cette API et n’apparaissent jamais sur aucune page.",
   "Si vous avez vraiment besoin d’un accès réseau, placez votre propre proxy inverse authentifié devant le runtime ; la solidité de cette authentification relève de votre déploiement."
  ],
  "docsBtn": "Ouvrir la référence API",
  "guideBtn": "Lire d’abord le guide utilisateur"
 },
 "de": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "Die BotWork-Runtime (Protokollserver) stellt eine HTTP + SSE API bereit. Prüfen Sie hier ihren lokalen Status; die vollständige Endpunktliste finden Sie in der Docs-API-Referenz.",
  "statusT": "Lokaler Runtime-Status",
  "upPill": "Läuft",
  "downPill": "Nicht erkannt",
  "upBody": "Diese Website hat einen BotWork-Prozess auf demselben Rechner erreicht; die Gesundheitsprüfung war erfolgreich.",
  "downBody": "Von dieser Website wurde kein laufender BotWork-Prozess erkannt. Die BotWork-Runtime lebt üblicherweise auf Ihrem eigenen Gerät — dass sie nicht auf diesem Server läuft, ist normal und bedeutet nicht, dass das Produkt nicht verfügbar ist.",
  "protoL": "Protokoll",
  "sessionsL": "Sitzungen",
  "checkedL": "Geprüft um",
  "startT": "Auf diesem Rechner starten",
  "startBody": "Entpacken Sie botwork.zip, setzen Sie die Umgebung im Paketverzeichnis (siehe „Einen Anbieter konfigurieren“ im Leitfaden) und starten Sie:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "Einstiegspunkte & Form",
  "entry": [
   "Die Basis-URL ist die eigene Adresse der Runtime: standardmäßig http://127.0.0.1:8787 (AF_HOST / AF_PORT ändern sie). In der Client-Form läuft sie auf Ihrem eigenen Gerät.",
   "Endpunkte gibt es in sechs Gruppen: Gesundheit & Sitzungen, Läufe & Ereignisse (SSE), Unterbrechungen (Genehmigungen), Katalog & Plugins, die schreibgeschützte Memory-Ansicht, Uploads & die Browser-Live-Card. Die API-Referenz listet jeden Endpunkt mit Parametern und Formen auf.",
   "Diese Seite prüft nur, schreibgeschützt: höchstens eine echte Prüfung pro 10 Sekunden, gegen den Prozess auf demselben Rechner wie diese Website. Ihn nicht zu erreichen, betrifft nur diese Statuskarte."
  ],
  "authT": "Authentifizierung (lesen Sie dies)",
  "auth": [
   "Die Protokoll-API im aktuellen Build hat keine eingebaute Token-Authentifizierung; die Aufruferidentität wird durch die Host-Zusammensetzung festgelegt. Sie ist nur für den Zugriff über Loopback oder ein vertrauenswürdiges LAN konzipiert — setzen Sie Port 8787 nicht direkt dem Internet aus.",
   "API-Keys der Anbieter leben nur in den Umgebungsvariablen des Runtime-Prozesses. Sie reisen niemals über diese API und erscheinen auf keiner Seite.",
   "Wenn Sie wirklich Netzwerkzugriff benötigen, stellen Sie Ihren eigenen authentifizierten Reverse-Proxy vor die Runtime; die Stärke dieser Authentifizierung liegt in der Verantwortung Ihrer Bereitstellung."
  ],
  "docsBtn": "API-Referenz öffnen",
  "guideBtn": "Zuerst den Nutzerleitfaden lesen"
 },
 "ru": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "Среда выполнения BotWork (сервер протокола) предоставляет API HTTP + SSE. Проверьте его локальный статус здесь; полный список эндпоинтов находится в справочнике API документации.",
  "statusT": "Локальный статус среды выполнения",
  "upPill": "Работает",
  "downPill": "Не обнаружено",
  "upBody": "Этот сайт достиг процесса BotWork на той же машине; проверка работоспособности пройдена.",
  "downBody": "С этого сайта не обнаружено запущенного процесса BotWork. Среда выполнения BotWork обычно находится на вашем собственном устройстве — отсутствие запуска на этом сервере нормально и не означает, что продукт недоступен.",
  "protoL": "Протокол",
  "sessionsL": "Сессии",
  "checkedL": "Проверено в",
  "startT": "Запустите его на этой машине",
  "startBody": "Распакуйте botwork.zip, настройте окружение в каталоге пакета (см. «Настройка поставщика» в руководстве) и запустите:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "Точки входа и форма",
  "entry": [
   "Базовый URL — это собственный адрес среды выполнения: http://127.0.0.1:8787 по умолчанию (AF_HOST / AF_PORT изменяют его). В клиентской форме он работает на вашем собственном устройстве.",
   "Эндпоинты делятся на шесть групп: работоспособность и сессии, запуски и события (SSE), прерывания (одобрения), каталог и плагины, интерфейс памяти только для чтения, загрузки и живая карточка браузера. Справочник API перечисляет каждый эндпоинт с параметрами и формами.",
   "Эта страница только зондирует, в режиме только чтения: не более одной реальной пробы каждые 10 секунд, против процесса на той же машине, что и этот сайт. Неудача доступа влияет только на эту карточку статуса."
  ],
  "authT": "Аутентификация (прочитайте это)",
  "auth": [
   "API протокола в текущей сборке не имеет встроенной аутентификации по токену; идентичность вызывающего фиксируется сборкой хоста. Он предназначен для доступа только через loopback или доверенную локальную сеть — не выставляйте порт 8787 напрямую в интернет.",
   "Ключи API провайдеров живут только в переменных окружения процесса среды выполнения. Они никогда не передаются через этот API и никогда не появляются ни на одной странице.",
   "Если вам действительно нужен сетевой доступ, поставьте собственный аутентифицированный обратный прокси перед средой выполнения; надёжность этой аутентификации — ответственность вашего развёртывания."
  ],
  "docsBtn": "Открыть справочник API",
  "guideBtn": "Сначала прочитайте руководство пользователя"
 },
 "pt": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "O runtime BotWork (servidor de protocolo) expõe uma API HTTP + SSE. Verifique aqui o seu estado local; a lista completa de endpoints está na referência da API da Documentação.",
  "statusT": "Estado local do runtime",
  "upPill": "Em execução",
  "downPill": "Não detetado",
  "upBody": "Este site alcançou um processo BotWork na mesma máquina; a verificação de estado foi aprovada.",
  "downBody": "Não foi detetado nenhum processo BotWork em execução a partir deste site. O runtime BotWork vive normalmente no seu próprio dispositivo — não estar em execução neste servidor é normal e não significa que o produto esteja indisponível.",
  "protoL": "Protocolo",
  "sessionsL": "Sessões",
  "checkedL": "Verificado às",
  "startT": "Inicie-o nesta máquina",
  "startBody": "Descompacte botwork.zip, defina o ambiente no diretório do pacote (consulte “Configurar um fornecedor” no guia) e inicie:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "Pontos de entrada e forma",
  "entry": [
   "O URL base é o endereço do próprio runtime: http://127.0.0.1:8787 por predefinição (AF_HOST / AF_PORT alteram-no). Na forma de cliente, funciona no seu próprio dispositivo.",
   "Os endpoints dividem-se em seis grupos: estado e sessões, execuções e eventos (SSE), interrupções (aprovações), catálogo e plugins, a face de memória só de leitura, uploads e o cartão ao vivo do navegador. A referência da API lista cada endpoint com parâmetros e formas.",
   "Esta página apenas sonda, só de leitura: no máximo uma sonda real a cada 10 segundos, contra o processo na mesma máquina que este site. Não o alcançar afeta apenas este cartão de estado."
  ],
  "authT": "Autenticação (leia isto)",
  "auth": [
   "A API de protocolo na versão atual não tem autenticação por token incorporada; a identidade do chamador é fixada pela montagem do anfitrião. Foi concebida para ser acedida apenas em loopback ou numa LAN de confiança — não exponha a porta 8787 diretamente à internet.",
   "As chaves API do fornecedor vivem apenas nas variáveis de ambiente do processo runtime. Nunca viajam através desta API e nunca aparecem em nenhuma página.",
   "Se realmente precisar de acesso em rede, coloque o seu próprio proxy inverso autenticado à frente do runtime; a força dessa autenticação é responsabilidade da sua implementação."
  ],
  "docsBtn": "Abrir a referência da API",
  "guideBtn": "Leia primeiro o guia do utilizador"
 },
 "it": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "Il runtime BotWork (server di protocollo) espone un'API HTTP + SSE. Controlla qui il suo stato locale; l'elenco completo degli endpoint è nel riferimento API della documentazione.",
  "statusT": "Stato locale del runtime",
  "upPill": "In esecuzione",
  "downPill": "Non rilevato",
  "upBody": "Questo sito ha raggiunto un processo BotWork sulla stessa macchina; il controllo di integrità è superato.",
  "downBody": "Nessun processo BotWork in esecuzione è stato rilevato da questo sito. Il runtime BotWork di solito risiede sul tuo dispositivo — non essere in esecuzione su questo server è normale e non significa che il prodotto non sia disponibile.",
  "protoL": "Protocollo",
  "sessionsL": "Sessioni",
  "checkedL": "Controllato alle",
  "startT": "Avvialo su questa macchina",
  "startBody": "Decomprimi botwork.zip, imposta l'ambiente nella directory del pacchetto (vedi “Configura un provider” nella guida) e avvia:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "Punti di ingresso e forma",
  "entry": [
   "L'URL di base è l'indirizzo del runtime stesso: http://127.0.0.1:8787 per impostazione predefinita (AF_HOST / AF_PORT lo modificano). Nella forma client funziona sul tuo dispositivo.",
   "Gli endpoint sono in sei gruppi: integrità e sessioni, esecuzioni ed eventi (SSE), interruzioni (approvazioni), catalogo e plugin, interfaccia memoria in sola lettura, upload e scheda live del browser. Il riferimento API elenca ogni endpoint con parametri e forme.",
   "Questa pagina esegue solo probe in sola lettura: al massimo un probe reale ogni 10 secondi, sul processo sulla stessa macchina di questo sito. Il mancato raggiungimento influisce solo su questa scheda di stato."
  ],
  "authT": "Autenticazione (leggi questo)",
  "auth": [
   "L'API di protocollo nella build attuale non ha autenticazione con token integrata; l'identità del chiamante è fissata dall'assemblaggio host. È progettata per essere raggiunta solo su loopback o su una LAN affidabile — non esporre la porta 8787 direttamente a internet.",
   "Le chiavi API dei provider risiedono solo nelle variabili di ambiente del processo runtime. Non transitano mai attraverso questa API e non appaiono mai su alcuna pagina.",
   "Se hai davvero bisogno di accesso di rete, metti un reverse proxy autenticato di tua proprietà davanti al runtime; la robustezza di tale autenticazione è responsabilità del tuo deployment."
  ],
  "docsBtn": "Apri il riferimento API",
  "guideBtn": "Leggi prima la guida utente"
 },
 "ar": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "يكشف وقت تشغيل BotWork (خادم البروتوكول) عن واجهة HTTP + SSE API. تحقق من حالته المحلية هنا؛ تعيش قائمة نقاط النهاية الكاملة في مرجع Docs API.",
  "statusT": "حالة وقت التشغيل المحلي",
  "upPill": "يعمل",
  "downPill": "لم يتم الكشف عنه",
  "upBody": "وصل هذا الموقع إلى عملية BotWork على الجهاز نفسه؛ واجتاز فحص السلامة.",
  "downBody": "لم يتم الكشف عن أي عملية BotWork قيد التشغيل من هذا الموقع. يعيش وقت تشغيل BotWork عادة على جهازك الخاص — عدم تشغيله على هذا الخادم أمر طبيعي ولا يعني أن المنتج غير متاح.",
  "protoL": "البروتوكول",
  "sessionsL": "الجلسات",
  "checkedL": "تم الفحص في",
  "startT": "شغّله على هذا الجهاز",
  "startBody": "فك ضغط botwork.zip، وعيّن البيئة في دليل الحزمة (راجع \"تهيئة موفر\" في الدليل)، وشغّل:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "نقاط الدخول والشكل",
  "entry": [
   "عنوان URL الأساسي هو عنوان وقت التشغيل نفسه: http://127.0.0.1:8787 افتراضياً (يغيره AF_HOST / AF_PORT). في نموذج العميل يعمل على جهازك الخاص.",
   "تأتي نقاط النهاية في ست مجموعات: السلامة والجلسات، والتشغيلات والأحداث (SSE)، والمقاطعات (الموافقات)، والكتالوج والإضافات، وواجهة الذاكرة للقراءة فقط، والتحميلات وبطاقة المتصفح الحية. يسرد مرجع API كل نقطة نهاية بالمعلمات والأشكال.",
   "تفحص هذه الصفحة فقط، للقراءة فقط: فحص حقيقي واحد على الأكثر كل 10 ثوانٍ، مقابل العملية على الجهاز نفسه كموقع هذا. عدم الوصول إليها يؤثر فقط على بطاقة الحالة هذه."
  ],
  "authT": "المصادقة (اقرأ هذا)",
  "auth": [
   "ليس لواجهة بروتوكول API في البناء الحالي مصادقة رمزية مدمجة؛ هوية المتصل مثبتة بتجميع المضيف. صُممت للوصول إليها على loopback أو شبكة LAN موثوقة فقط — لا تعرّض المنفذ 8787 مباشرة للإنترنت.",
   "تعيش مفاتيح API للموفر فقط في متغيرات بيئة عملية وقت التشغيل. لا تنتقل أبداً عبر واجهة API هذه ولا تظهر أبداً على أي صفحة.",
   "إذا كنت تحتاج حقاً إلى الوصول عبر الشبكة، ضع وكيلك العكسي المصادق الخاص أمام وقت التشغيل؛ قوة تلك المصادقة هي مسؤولية نشرك."
  ],
  "docsBtn": "افتح مرجع API",
  "guideBtn": "اقرأ دليل المستخدم أولاً"
 },
 "hi": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "BotWork रनटाइम (प्रोटोकॉल सर्वर) एक HTTP + SSE API प्रदान करता है। यहाँ इसकी स्थानीय स्थिति जाँचें; पूर्ण एंडपॉइंट सूची Docs API संदर्भ में है।",
  "statusT": "स्थानीय रनटाइम स्थिति",
  "upPill": "चल रहा है",
  "downPill": "पता नहीं चला",
  "upBody": "इस साइट ने उसी मशीन पर एक BotWork प्रक्रिया तक पहुँच बनाई; स्वास्थ्य जाँच पास हो गई।",
  "downBody": "इस साइट से कोई चलती हुई BotWork प्रक्रिया पता नहीं चली। BotWork रनटाइम आमतौर पर आपके अपने डिवाइस पर रहता है — इस सर्वर पर न चलना सामान्य है और इसका अर्थ यह नहीं कि उत्पाद अनुपलब्ध है।",
  "protoL": "प्रोटोकॉल",
  "sessionsL": "सत्र",
  "checkedL": "जाँच का समय",
  "startT": "इसे इस मशीन पर शुरू करें",
  "startBody": "botwork.zip को अनपैक करें, पैकेज निर्देशिका में वातावरण सेट करें (गाइड में \"एक प्रदाता कॉन्फ़िगर करें\" देखें), और लॉन्च करें:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "प्रवेश बिंदु और आकार",
  "entry": [
   "आधार URL रनटाइम का अपना पता है: डिफ़ॉल्ट रूप से http://127.0.0.1:8787 (AF_HOST / AF_PORT इसे बदलते हैं)। क्लाइंट रूप में यह आपके अपने डिवाइस पर चलता है।",
   "एंडपॉइंट छह समूहों में आते हैं: स्वास्थ्य और सत्र, रन और इवेंट (SSE), इंटरप्ट (अनुमोदन), कैटलॉग और प्लगइन, केवल-पढ़ने योग्य मेमोरी फ़ेस, अपलोड और ब्राउज़र लाइव कार्ड। API संदर्भ हर एंडपॉइंट को पैरामीटर और आकार के साथ सूचीबद्ध करता है।",
   "यह पेज केवल जाँच करता है, केवल-पढ़ने योग्य: प्रति 10 सेकंड में अधिकतम एक वास्तविक जाँच, इस साइट वाली उसी मशीन पर प्रक्रिया के विरुद्ध। वहाँ तक न पहुँच पाना केवल इस स्थिति कार्ड को प्रभावित करता है।"
  ],
  "authT": "प्रमाणीकरण (इसे पढ़ें)",
  "auth": [
   "वर्तमान बिल्ड में प्रोटोकॉल API में कोई अंतर्निहित टोकन प्रमाणीकरण नहीं है; कॉलर पहचान होस्ट असेंबली द्वारा तय होती है। यह केवल लूपबैक या विश्वसनीय LAN पर पहुँचने के लिए डिज़ाइन किया गया है — पोर्ट 8787 को सीधे इंटरनेट पर उजागर न करें।",
   "प्रदाता API की केवल रनटाइम प्रक्रिया के वातावरण चरों में रहती हैं। वे कभी इस API से नहीं गुज़रतीं और किसी पेज पर कभी दिखाई नहीं देतीं।",
   "यदि आपको वास्तव में नेटवर्क एक्सेस की आवश्यकता है, तो रनटाइम के सामने अपना प्रमाणित रिवर्स प्रॉक्सी रखें; उस प्रमाणीकरण की मज़बूती आपके परिनियोजन की ज़िम्मेदारी है।"
  ],
  "docsBtn": "API संदर्भ खोलें",
  "guideBtn": "पहले उपयोगकर्ता गाइड पढ़ें"
 },
 "id": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "Runtime BotWork (server protokol) mengekspos API HTTP + SSE. Periksa status lokalnya di sini; daftar endpoint lengkap ada di referensi API Dokumentasi.",
  "statusT": "Status runtime lokal",
  "upPill": "Berjalan",
  "downPill": "Tidak terdeteksi",
  "upBody": "Situs ini menjangkau proses BotWork di mesin yang sama; pemeriksaan kesehatan lulus.",
  "downBody": "Tidak ada proses BotWork yang berjalan terdeteksi dari situs ini. Runtime BotWork biasanya berada di perangkat Anda sendiri — tidak berjalan di server ini adalah hal normal dan tidak berarti produk tidak tersedia.",
  "protoL": "Protokol",
  "sessionsL": "Sesi",
  "checkedL": "Diperiksa pada",
  "startT": "Mulai di mesin ini",
  "startBody": "Bongkar botwork.zip, atur lingkungan di direktori paket (lihat “Konfigurasikan penyedia” di panduan), dan jalankan:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "Titik masuk & bentuk",
  "entry": [
   "URL dasar adalah alamat runtime itu sendiri: http://127.0.0.1:8787 secara default (AF_HOST / AF_PORT mengubahnya). Dalam bentuk klien, ia berjalan di perangkat Anda sendiri.",
   "Endpoint terbagi dalam enam grup: kesehatan & sesi, run & peristiwa (SSE), interupsi (persetujuan), katalog & plugin, tampilan memori hanya-baca, unggahan & kartu langsung browser. Referensi API mencantumkan setiap endpoint dengan parameter dan bentuknya.",
   "Halaman ini hanya memeriksa, hanya-baca: maksimal satu pemeriksaan nyata per 10 detik, terhadap proses di mesin yang sama dengan situs ini. Gagal menjangkaunya hanya memengaruhi kartu status ini."
  ],
  "authT": "Autentikasi (baca ini)",
  "auth": [
   "API protokol dalam build saat ini tidak memiliki autentikasi token bawaan; identitas pemanggil ditetapkan oleh rakitan host. API ini dirancang untuk dijangkau hanya di loopback atau LAN tepercaya — jangan ekspos port 8787 langsung ke internet.",
   "Kunci API penyedia hanya berada di variabel lingkungan proses runtime. Kunci tersebut tidak pernah melewati API ini dan tidak pernah muncul di halaman mana pun.",
   "Jika Anda benar-benar memerlukan akses jaringan, tempatkan reverse proxy terautentikasi Anda sendiri di depan runtime; kekuatan autentikasi tersebut adalah tanggung jawab penerapan Anda."
  ],
  "docsBtn": "Buka referensi API",
  "guideBtn": "Baca panduan pengguna terlebih dahulu"
 },
 "vi": {
  "t": "API · Bot Work",
  "h": "BotWork API",
  "sub": "Runtime BotWork (máy chủ giao thức) cung cấp API HTTP + SSE. Kiểm tra trạng thái cục bộ của nó tại đây; danh sách đầy đủ các endpoint nằm trong tài liệu tham khảo API của Docs.",
  "statusT": "Trạng thái runtime cục bộ",
  "upPill": "Đang chạy",
  "downPill": "Không phát hiện",
  "upBody": "Trang này đã kết nối tới một tiến trình BotWork trên cùng một máy; kiểm tra sức khỏe đã đạt.",
  "downBody": "Không phát hiện tiến trình BotWork đang chạy từ trang này. Runtime BotWork thường nằm trên thiết bị của chính bạn — không chạy trên máy chủ này là bình thường và không có nghĩa là sản phẩm không khả dụng.",
  "protoL": "Giao thức",
  "sessionsL": "Phiên",
  "checkedL": "Đã kiểm tra lúc",
  "startT": "Khởi động nó trên máy này",
  "startBody": "Giải nén botwork.zip, đặt môi trường trong thư mục gói (xem “Cấu hình nhà cung cấp” trong hướng dẫn), và khởi chạy:",
  "startCmd": "pm2 start dist/src/server-main.js --name botwork",
  "entryT": "Điểm vào & hình dạng",
  "entry": [
   "URL cơ sở là địa chỉ của chính runtime: mặc định http://127.0.0.1:8787 (AF_HOST / AF_PORT thay đổi nó). Ở dạng ứng dụng khách, nó chạy trên thiết bị của chính bạn.",
   "Các endpoint gồm sáu nhóm: sức khỏe & phiên, chạy & sự kiện (SSE), ngắt (phê duyệt), danh mục & plugin, mặt bộ nhớ chỉ đọc, tải lên & thẻ trực tiếp của trình duyệt. Tài liệu tham khảo API liệt kê mọi endpoint với tham số và hình dạng.",
   "Trang này chỉ thăm dò, chỉ đọc: tối đa một lần thăm dò thực mỗi 10 giây, đối với tiến trình trên cùng máy với trang này. Không kết nối được chỉ ảnh hưởng đến thẻ trạng thái này."
  ],
  "authT": "Xác thực (hãy đọc phần này)",
  "auth": [
   "API giao thức trong bản dựng hiện tại không có xác thực token tích hợp; danh tính người gọi được cố định bởi lắp ráp máy chủ. Nó được thiết kế để chỉ truy cập trên loopback hoặc LAN đáng tin cậy — không để lộ cổng 8787 trực tiếp ra internet.",
   "Khóa API của nhà cung cấp chỉ nằm trong các biến môi trường của tiến trình runtime. Chúng không bao giờ truyền qua API này và không bao giờ xuất hiện trên bất kỳ trang nào.",
   "Nếu bạn thực sự cần truy cập mạng, hãy đặt proxy ngược đã xác thực của riêng bạn trước runtime; độ mạnh của xác thực đó là trách nhiệm triển khai của bạn."
  ],
  "docsBtn": "Mở tài liệu tham khảo API",
  "guideBtn": "Đọc hướng dẫn sử dụng trước"
 }
};
