// loopcont31: image-generation precheck. When neither the user's own
// image endpoint nor a deployment backend exists, a clear image request
// must fail fast and honestly BEFORE any model call — previously the
// model burned ~3 calls (tool_search -> generate_image -> explain) and
// an approval interrupt could park waiting for a call that could never
// succeed. Pure functions; the loop short-circuits with a completed,
// localized reply (zero model calls, zero charge).

const LANGS = ["zh", "tw", "en", "ja", "ko", "es", "fr", "de", "ru", "pt", "it", "ar", "hi", "id", "vi"] as const;
export type PrecheckLang = (typeof LANGS)[number];

export function precheckLang(language: string | undefined, task: string): PrecheckLang {
  /* loop59: locale tags (zh-CN/zh_CN/de-DE) normalize like sites. */
  const tag59 = String(language ?? "").trim().toLowerCase().replace(/_/g, "-");
  if (tag59 === "zh-tw" || tag59 === "zh-hk" || tag59 === "zh-mo" || tag59.startsWith("zh-hant")) return "tw";
  const primary59 = tag59.split("-")[0] ?? "";
  if ((LANGS as readonly string[]).includes(primary59)) return primary59 as PrecheckLang;
  if (primary59 === "in") return "id";
  // No anchor: follow the message itself (CJK scripts first).
  if (/[぀-ヿ]/.test(task)) return "ja";
  if (/[가-힯]/.test(task)) return "ko";
  if (/[一-鿿]/.test(task)) return "zh";
  if (/[؀-ۿ]/.test(task)) return "ar";
  if (/[Ѐ-ӿ]/.test(task)) return "ru";
  if (/[ऀ-ॿ]/.test(task)) return "hi";
  /* loopcont49 P2: Latin-script tasks had no cue and fell back to
     English even when clearly de/fr/es/pt/it/id/vi. Keyword cues
     from the image-intent verbs/nouns themselves. */
  const low49 = task.toLowerCase();
  if (/\b(bitte|erstelle|generiere|zeichne|bild|katze|hund)\b/.test(low49)) return "de";
  if (/\b(génère|crée|dessine|image de|chat|chien|s'il vous plaît)\b/.test(low49)) return "fr";
  if (/\b(genera|dibuja|imagen|por favor)\b/.test(low49)) return "es";
  if (/\b(gere|desenha|imagem|por favor)\b/.test(low49)) return "pt";
  if (/\b(disegna|immagine|per favore)\b/.test(low49)) return "it";
  if (/\b(buat|gambar|tolong)\b/.test(low49)) return "id";
  if (/\b(tạo|vẽ|hình|tranh)\b/.test(low49)) return "vi";
  return "en";
}

/**
 * Strong image-generation/edit intent only. Questions ABOUT image
 * generation (how/where to configure) are not short-circuited — the
 * model can explain those; only an actual draw/edit request is.
 */
/** loopcont39: data-chart intent (bar/line/pie of numbers) is NOT image
    generation — it renders as an in-bubble chart card (present_card),
    zero image backend needed. Colloquial "画成柱状图" used to fall into
    the image precheck and get refused. */
export function isDataChartIntent(task: string): boolean {
  /* loopcont50 P1: intent lives at the head of the message; a long
     pasted description after it must not disable recognition (the
     old >4000 length gate let 5k/50k-char image asks bypass the
     zero-cost precheck into a real model round). Scan the head
     window only, so a long document merely quoting an image ask
     deep inside is not short-circuited either. */
  const t = String(task || "").trim().slice(0, 4000);
  if (!t) return false;
  return /(柱状图|柱狀圖|条形图|條形圖|折线图|折線圖|饼图|餅圖|饼状图|散点图|散點圖|面积图|面積圖|数据图|數據圖|统计图|統計圖|图表|圖表|bar\s?chart|line\s?chart|pie\s?chart|column\s?chart|scatter\s?(plot|chart)|histogram)/i.test(t);
}

const IMAGE_NEG65 = /(不要|不用|别|別|无需|無需|不必|不需要|不需|请勿|請勿|禁止)[^，。！？\n]{0,12}(画|畫|生图|生圖|绘图|繪圖|生成|出图|出圖|作图|作圖|图片|圖片|图像|圖像)|\b(do\s*not|don't|dont|no\s+need\s+to|without|never)\b[^.\n]{0,24}\b(draw|paint|sketch|generate|create|make|image|picture)\b|\bno\s+(image|picture|drawing)\b|\bno\s+(dibujes|generes|crees)\b|\bsin\s+dibujar\b|\bne\s+dessine\s+pas\b|\bsans\s+dessiner\b|\bnicht\s+(zeichnen|malen|generieren)\b|\bzeichne\s+nicht\b|\bkein\s+bild\b|\bnão\s+(desenhe|desenha|gere)\b|\bsem\s+desenhar\b|\bnon\s+(disegnare|generare)\b|\bsenza\s+disegnare\b|не\s+(рисуй|генерируй|создавай)|لا\s+(ترسم|تولّد|تولد)|描かないで|生成しないで|画像は不要|그리지\s*마|생성하지\s*마|मत\s+बनाओ|तस्वीर\s+मत|\bjangan\s+(gambar|menggambar|buat\s+gambar)\b|đừng\s+vẽ|không\s+(vẽ|tạo\s+hình)/i;
const IMAGE_HOW65 = /(怎么|如何|怎样|怎樣)[^，。！？\n]{0,16}(画|畫|生图|生圖|绘图|繪圖|绘制|繪製|生成图片|生成圖片)|(画图|畫圖|生图|生圖|绘图|繪圖)[^，。！？\n]{0,8}(方法|步骤|步驟|教程|技巧)|\bhow\s+(to|do|can)\b[^.\n]{0,24}\b(draw|paint|sketch|generate|create)\b|\b(steps?|tutorial|guide)\b[^.\n]{0,24}\b(draw|paint|sketch)\b|\bcómo\s+(dibujar|generar)\b|\bcomment\s+(dessiner|générer)\b|\bwie\s+(zeichne|male|generiere)\b|\bcomo\s+(desenhar|gerar)\b|\bcome\s+(disegnare|generare)\b|как\s+(нарисовать|сгенерировать)|كيف\s+(أرسم|ارسم|أولّد)|描き方|生成の仕方|どうやって描|그리는\s*(법|방법)|어떻게\s*그려|कैसे\s+(बनाएं|बनाऊं|बनाऊँ)|\bcara\s+(menggambar|membuat\s+gambar)\b|\bbagaimana\s+menggambar\b|cách\s+vẽ|làm\s+sao\s+vẽ|vẽ\s+như\s+thế\s+nào/i;
const IMAGE_BARE65 = /(画|畫)(一|两|兩|几|幾)?(只|隻|条|條|头|頭)|\b(draw|paint|sketch)\s+(me\s+)?(a|an|the|some|my|your)\s+(?!conclusion\b|attention\b|distinction\b|parallel\b|comparison\b|analogy\b|inference\b|lesson\b|blank\b|breath\b|water\b|blood\b|town\b|architecture\b|system\b|process\b|outline\b|plan\b|line\b)\w+|\b(draw|paint|sketch)\s+\w+\s+for\s+me\b|\b(dibuja|pinta)\s+(un|una|el|la|mi)\s+\w+|\b(dessine|peins)\s+(un|une|le|la|mon|ma)\s+\S+|\b(zeichne|male|mal)\s+(mir\s+)?(ein|eine|einen|den|die|das|mein\w*)\s+\w+|\b(desenha|pinta)\s+(um|uma|o|a|meu|minha)\s+\w+|\b(disegna|dipingi)\s+(un|una|uno|il|la|mio|mia)\s+\w+|(нарисуй|нарисуйте|рисуй)\s+\S+|(ارسم|ارسمي)\s+\S+|\S{1,12}を描いて|\S{1,12}(을|를)\s*(그려|그려줘|그려주세요)|(पेंटिंग|ड्राइंग)|\b(gambarkan|lukis|lukiskan)\s+\w+|\bvẽ\s+\S+/i;
function imageExempt65(task: string, intentRe: RegExp): boolean {
  /* loop65 P2 positional exemption, see apply65-p2.py header. */
  const t = String(task || '').slice(0, 4000);
  const im = intentRe.exec(t);
  if (!im) return false;
  const neg = IMAGE_NEG65.exec(t);
  if (neg && neg.index < im.index + im[0].length) return true; /* loop65: postposed negation (hi) overlaps intent */
  const how = IMAGE_HOW65.exec(t);
  if (how && how.index <= im.index) return true;
  return false;
}

export function isImageGenIntent(task: string): boolean {
  const t = String(task || "").trim().slice(0, 4000); /* loopcont50 P1 head-scan, see isDataChartIntent */
  if (!t) return false;
  const low = t.toLowerCase();
  if (isDataChartIntent(t)) return false; /* loopcont39 */
  if (/(流程图|流程圖|思维导图|思維導圖|示意图|示意圖|diagram|flowchart|chart)/i.test(t)) return false;
  // Meta questions about setup/how-to: let the model answer.
  if (/(怎么|如何|怎样|在哪|哪里|设置|配置|开启|启用|how (do|to|can)|where (do|can|is)|configure|set ?up|enable)/i.test(t)
      && !/(画|生成|绘制|draw|generate|create|make)/i.test(t)) return false;
  const patterns: RegExp[] = [
    // zh/tw imperative draw/generate + image noun (or bare 生图/绘图)
    /(生图|绘图|畫圖|画图|出图|作图)/,
    /(画|畫)(一|两|兩|几|幾)?(张|張|幅|个|個)/,
    /(画|畫|生成|绘制|繪製|做|制作|製作|来|來|给我|給我|帮我|幫我)[^，。！？\n]{0,24}(图片|圖片|图像|圖像|插图|插圖|海报|海報|头像|頭像|壁纸|壁紙|照片|图|圖)/,
    /(图片|圖片|图像|圖像|插图|插圖|海报|海報|头像|頭像|壁纸|壁紙)[^，。！？\n]{0,12}(生成|画|畫|做)/,
    /(改图|改圖|修图|修圖|编辑这张图|編輯這張圖|把这张图|把這張圖)/,
    // en
    /\b(generate|create|draw|make|paint|render|design)\b[^.\n]{0,40}\b(image|picture|photo|illustration|poster|avatar|wallpaper|artwork|drawing)\b/i,
    /\b(image|picture|illustration|poster|avatar|wallpaper)\b[^.\n]{0,20}\b(of|showing|with)\b/i,
    /\bedit (this|the) (image|picture|photo)\b/i,
    // ja / ko
    /(画像|イラスト|絵).{0,12}(生成|描|作)/,
    /(生成|描いて|作って).{0,12}(画像|イラスト|絵)/,
    /(이미지|그림|일러스트).{0,12}(생성|그려|만들)/,
    /(생성|그려|만들어).{0,12}(이미지|그림|일러스트)/,
    // es/fr/de/pt/it
    /\b(genera|crea|dibuja|génère|crée|dessine|erstelle|generiere|zeichne|gere|cria|desenha|genera|crea|disegna)\b[^.\n]{0,40}\b(imagen|image|bild|imagem|immagine|foto|photo|illustration|ilustración|ilustração|illustrazione)\b/i,
    // ru / ar / hi / id / vi
    /(нарисуй|сгенерируй|создай).{0,30}(картин|изображ|фото|иллюстрац)/i,
    /(ارسم|أنشئ|ولّد|اصنع).{0,30}(صورة|رسم|ملصق)/,
    /(तस्वीर|छवि|चित्र).{0,20}(बनाओ|बनाएं|बना)/,
    /(बनाओ|बनाएं).{0,20}(तस्वीर|छवि|चित्र)/,
    /\b(buat|gambar|hasilkan)\b[^.\n]{0,40}\b(gambar|ilustrasi|poster|foto)\b/i,
    /\b(tạo|vẽ|sinh)\b[^.\n]{0,40}\b(hình|ảnh|tranh|poster)\b/i,
  ];
  const hit65 = patterns.some((re) => re.test(t) || re.test(low)) || IMAGE_BARE65.test(t); /* loop65 P2 bare draw-object */
  if (!hit65) return false;
  if (imageExempt65(t, new RegExp(patterns.map((re) => re.source).join('|') + '|' + IMAGE_BARE65.source, 'i'))) return false; /* loop65 P2 negation/how-to */
  return true;
}

const MESSAGES: Record<PrecheckLang, string> = {
  zh: "现在还不能生图：还没有配置图像生成后端，我没有假装生成，也没有为此调用模型。你可以在「设置 → 图像生成」里填自己的图像端点（端点、密钥、模型），按你自己的服务商计费；填好后回到这里再让我画就行。不要把图像密钥粘贴到聊天里。",
  tw: "現在還不能生圖：還沒有設定影像生成後端，我沒有假裝生成，也沒有為此呼叫模型。你可以在「設定 → 影像生成」填自己的影像端點（端點、密鑰、模型），按你自己的服務商計費；填好後回到這裡再讓我畫就行。不要把影像密鑰貼到聊天裡。",
  en: "I can't generate images yet: no image-generation backend is configured, so nothing was generated and no model call was spent on it. Add your own image endpoint (endpoint, key, model) in Settings → Image generation — billed by your provider — then ask me again here. Please don't paste an image key into chat.",
  ja: "まだ画像を生成できません：画像生成バックエンドが未設定のため、何も生成せず、モデル呼び出しも使っていません。「設定 → 画像生成」で自分の画像エンドポイント（エンドポイント、キー、モデル）を追加してください（料金はご自身のプロバイダー課金）。設定後、ここでもう一度頼んでください。画像キーをチャットに貼らないでください。",
  ko: "아직 이미지를 생성할 수 없습니다: 이미지 생성 백엔드가 설정되지 않아 아무것도 생성하지 않았고 모델 호출도 쓰지 않았습니다. 「설정 → 이미지 생성」에서 자신의 이미지 엔드포인트(엔드포인트, 키, 모델)를 추가하세요(요금은 본인 제공업체 청구). 설정 후 여기서 다시 요청하세요. 이미지 키를 채팅에 붙여넣지 마세요.",
  es: "Todavía no puedo generar imágenes: no hay ningún backend de generación de imágenes configurado, así que no se generó nada ni se gastó ninguna llamada al modelo. Añade tu propio endpoint de imágenes (endpoint, clave, modelo) en Ajustes → Generación de imágenes, facturado por tu proveedor, y vuelve a pedírmelo aquí. No pegues una clave de imágenes en el chat.",
  fr: "Je ne peux pas encore générer d'images : aucun backend de génération d'images n'est configuré, donc rien n'a été généré et aucun appel modèle n'a été dépensé. Ajoutez votre propre endpoint d'images (endpoint, clé, modèle) dans Réglages → Génération d'images, facturé par votre fournisseur, puis redemandez-moi ici. Ne collez pas de clé d'images dans le chat.",
  de: "Ich kann noch keine Bilder erzeugen: Es ist kein Bild-Backend konfiguriert, also wurde nichts erzeugt und kein Modellaufruf verbraucht. Füge in Einstellungen → Bildgenerierung deinen eigenen Bild-Endpunkt hinzu (Endpunkt, Schlüssel, Modell; Abrechnung über deinen Anbieter) und frag mich dann hier erneut. Bitte keinen Bildschlüssel in den Chat einfügen.",
  ru: "Я пока не могу генерировать изображения: бэкенд генерации изображений не настроен, поэтому ничего не сгенерировано и вызовы модели не тратились. Добавьте свой endpoint изображений (endpoint, ключ, модель) в «Настройки → Генерация изображений» — оплата у вашего провайдера, — затем попросите снова здесь. Не вставляйте ключ изображений в чат.",
  pt: "Ainda não consigo gerar imagens: nenhum backend de geração de imagens está configurado, então nada foi gerado e nenhuma chamada de modelo foi gasta. Adicione seu próprio endpoint de imagens (endpoint, chave, modelo) em Configurações → Geração de imagens, cobrado pelo seu provedor, e peça de novo aqui. Não cole uma chave de imagens no chat.",
  it: "Non posso ancora generare immagini: nessun backend di generazione immagini è configurato, quindi non è stato generato nulla e nessuna chiamata al modello è stata spesa. Aggiungi il tuo endpoint immagini (endpoint, chiave, modello) in Impostazioni → Generazione immagini, fatturato dal tuo provider, poi chiedimelo di nuovo qui. Non incollare una chiave immagini nella chat.",
  ar: "لا أستطيع توليد الصور بعد: لا توجد خلفية لتوليد الصور مُهيأة، لذا لم يتم توليد شيء ولم تُستهلك أي مكالمة نموذج. أضف نقطة نهاية الصور الخاصة بك (النقطة، المفتاح، النموذج) في الإعدادات ← توليد الصور، وستُحاسب من مزوّدك، ثم اطلب مني هنا مجددًا. لا تلصق مفتاح الصور في المحادثة.",
  hi: "मैं अभी छवियाँ नहीं बना सकता: कोई छवि-जनरेशन बैकएंड कॉन्फ़िगर नहीं है, इसलिए कुछ नहीं बना और कोई मॉडल कॉल भी खर्च नहीं हुई। सेटिंग्स → छवि जनरेशन में अपना छवि एंडपॉइंट (एंडपॉइंट, कुंजी, मॉडल) जोड़ें — बिल आपके प्रदाता से आएगा — फिर यहाँ फिर से कहें। छवि कुंजी चैट में न चिपकाएँ।",
  id: "Saya belum bisa membuat gambar: belum ada backend pembuatan gambar yang dikonfigurasi, jadi tidak ada yang dibuat dan tidak ada panggilan model yang terpakai. Tambahkan endpoint gambar Anda sendiri (endpoint, kunci, model) di Pengaturan → Pembuatan gambar, ditagih oleh penyedia Anda, lalu minta lagi di sini. Jangan tempel kunci gambar ke chat.",
  vi: "Tôi chưa tạo được hình: chưa cấu hình backend tạo hình, nên không có gì được tạo và không tốn lượt gọi mô hình nào. Hãy thêm endpoint hình của riêng bạn (endpoint, khóa, mô hình) trong Cài đặt → Tạo hình, tính phí bởi nhà cung cấp của bạn, rồi yêu cầu lại tại đây. Đừng dán khóa hình vào chat.",
};

export function imageBackendMissingText(language: string | undefined, task: string): string {
  return MESSAGES[precheckLang(language, task)];
}

/* loop59 P1: admitting-phase cancel/failure used to ledger only the
   user bubble + an English summary — the conversation showed a
   dangling question with no stopped marker. These localized texts
   land as the assistant bubble AND the session summary. */
const ADMISSION_STOPPED59: Record<PrecheckLang, string> = {
  zh: "已停止：这次任务在准备阶段被取消，没有开始运行，也没有收费。",
  tw: "已停止：這次任務在準備階段被取消，沒有開始運行，也沒有收費。",
  en: "Stopped: this task was cancelled while it was still being prepared; it never ran and nothing was charged.",
  ja: "停止しました：このタスクは準備段階でキャンセルされ、実行も課金もされていません。",
  ko: "중지됨: 이 작업은 준비 단계에서 취소되어 실행되지 않았고 요금도 부과되지 않았습니다.",
  es: "Detenido: esta tarea se canceló mientras aún se preparaba; nunca se ejecutó y no se cobró nada.",
  fr: "Arrêté : cette tâche a été annulée pendant sa préparation ; elle ne s'est jamais exécutée et rien n'a été facturé.",
  de: "Gestoppt: Diese Aufgabe wurde noch in der Vorbereitung abgebrochen; sie lief nie und es wurde nichts berechnet.",
  ru: "Остановлено: задача была отменена на этапе подготовки; она не запускалась, плата не взималась.",
  pt: "Interrompido: esta tarefa foi cancelada ainda na preparação; nunca foi executada e nada foi cobrado.",
  it: "Interrotto: questa attività è stata annullata durante la preparazione; non è mai stata eseguita e non è stato addebitato nulla.",
  ar: "تم الإيقاف: أُلغيت هذه المهمة أثناء التحضير؛ لم تُنفَّذ أبدًا ولم يُخصم أي مبلغ.",
  hi: "रुका हुआ: यह कार्य तैयारी के दौरान रद्द कर दिया गया; यह कभी चला नहीं और कोई शुल्क नहीं लिया गया।",
  id: "Dihentikan: tugas ini dibatalkan saat masih disiapkan; tidak pernah berjalan dan tidak ada biaya.",
  vi: "Đã dừng: tác vụ này bị hủy khi đang chuẩn bị; nó chưa từng chạy và không bị tính phí.",
};
const ADMISSION_FAILED59: Record<PrecheckLang, string> = {
  zh: "这次任务没能准备好（工具/模型装配失败），没有开始运行，也没有收费。请重试。",
  tw: "這次任務沒能準備好（工具/模型裝配失敗），沒有開始運行，也沒有收費。請重試。",
  en: "This task could not be prepared (tool/model assembly failed) and did not start; nothing was charged. Please retry.",
  ja: "このタスクは準備できませんでした（ツール/モデルの組み立て失敗）。開始も課金もされていません。再試行してください。",
  ko: "이 작업을 준비하지 못했습니다(도구/모델 조립 실패). 시작되지 않았고 요금도 부과되지 않았습니다. 다시 시도하세요.",
  es: "Esta tarea no pudo prepararse (falló el ensamblaje de herramientas/modelo) y no se inició; no se cobró nada. Inténtalo de nuevo.",
  fr: "Cette tâche n'a pas pu être préparée (échec d'assemblage outils/modèle) et n'a pas démarré ; rien n'a été facturé. Réessayez.",
  de: "Diese Aufgabe konnte nicht vorbereitet werden (Werkzeug-/Modellaufbau fehlgeschlagen) und wurde nicht gestartet; es wurde nichts berechnet. Bitte erneut versuchen.",
  ru: "Задачу не удалось подготовить (сбой сборки инструментов/модели), она не запускалась; плата не взималась. Повторите попытку.",
  pt: "Esta tarefa não pôde ser preparada (falha na montagem de ferramentas/modelo) e não foi iniciada; nada foi cobrado. Tente novamente.",
  it: "Questa attività non è stata preparata (assemblaggio strumenti/modello non riuscito) e non è stata avviata; non è stato addebitato nulla. Riprova.",
  ar: "تعذّر تحضير هذه المهمة (فشل تجميع الأدوات/النموذج) ولم تبدأ؛ لم يُخصم أي مبلغ. حاول مجددًا.",
  hi: "यह कार्य तैयार नहीं हो सका (टूल/मॉडल असेंबली विफल) और शुरू नहीं हुआ; कोई शुल्क नहीं लिया गया। फिर प्रयास करें।",
  id: "Tugas ini tidak dapat disiapkan (perakitan alat/model gagal) dan tidak dimulai; tidak ada biaya. Coba lagi.",
  vi: "Tác vụ này không chuẩn bị được (lắp ráp công cụ/mô hình thất bại) và chưa bắt đầu; không bị tính phí. Hãy thử lại.",
};
export function admissionStoppedText59(language: string | undefined, task: string): string {
  return ADMISSION_STOPPED59[precheckLang(language, task)];
}
export function admissionFailedText59(language: string | undefined, task: string): string {
  return ADMISSION_FAILED59[precheckLang(language, task)];
}

/* loop59b: loop-phase cancel (assembly already done, model call in
   flight) also left an orphan user bubble. Generic stopped marker
   for that path; admission-phase keeps its own text above. */
const RUN_STOPPED59: Record<PrecheckLang, string> = {
  zh: "已停止：这次任务已被取消。",
  tw: "已停止：這次任務已被取消。",
  en: "Stopped: this task was cancelled.",
  ja: "停止しました：このタスクはキャンセルされました。",
  ko: "중지됨: 이 작업이 취소되었습니다.",
  es: "Detenido: esta tarea fue cancelada.",
  fr: "Arrêté : cette tâche a été annulée.",
  de: "Gestoppt: Diese Aufgabe wurde abgebrochen.",
  ru: "Остановлено: задача была отменена.",
  pt: "Interrompido: esta tarefa foi cancelada.",
  it: "Interrotto: questa attività è stata annullata.",
  ar: "تم الإيقاف: أُلغيت هذه المهمة.",
  hi: "रुका हुआ: यह कार्य रद्द कर दिया गया।",
  id: "Dihentikan: tugas ini dibatalkan.",
  vi: "Đã dừng: tác vụ này đã bị hủy.",
};
export function runStoppedText59(language: string | undefined, task: string): string {
  return RUN_STOPPED59[precheckLang(language, task)];
}
