import { DEMO_TODAY, taskCounts } from "./projects";
import { DEMO_ORG } from "./workspaces";

// Демо-данные для каркасов страниц. Заменить на данные из API.
// Пользовательский контент (описания пород и т. п.) хранится как есть —
// здесь он дан на трёх языках только для наглядности демо.

export const demoOrg = { members: 8 };

// ---------- Главная ----------

export const demoProjects = [
  { id: "a", letter: "A", records: 24 },
  { id: "b", letter: "B", records: 17 },
  { id: "c", letter: "C", records: 9 },
  { id: "d", letter: "D", records: 3 },
];

// when: { time: "14:32" } или { daysAgo: 1 }
export const demoRecords = [
  { id: "GN-0143", type: "outcrop", project: "A", when: { time: "14:32" } },
  { id: "GN-0142", type: "attitude", project: "A", when: { time: "13:50" } },
  { id: "GN-0141", type: "sample", project: "B", when: { daysAgo: 1 } },
  { id: "GN-0140", type: "well", project: "B", when: { daysAgo: 1 } },
];

export const demoNews = [
  { id: 1, ago: { value: -2, unit: "hour" } },
  { id: 2, ago: { value: -1, unit: "day" } },
  { id: 3, ago: { value: -3, unit: "day" } },
];

// ---------- Записи ----------

const tx = (ru, uz, en) => ({ ru, uz, en });

// "S0 045/32" → { el, az, dip, quality }
const ms = (list, quality = "good") =>
  list.map((s, i) => {
    const [el, rest] = s.split(" ");
    const [az, dip] = rest.split("/").map(Number);
    return { id: `m${i + 1}`, el, az, dip, quality: i % 3 === 2 ? "fair" : quality, note: "" };
  });

// Образцы S-0143-A, S-0143-B …
const ANALYSIS_CYCLE = ["thinSection", "chemistry", "none", "mineralogy"];
const samplesOf = (id, n, kind = "rock") =>
  Array.from({ length: n }, (_, i) => ({
    id: `S-${id.slice(3)}-${String.fromCharCode(65 + i)}`,
    kind,
    analysis: ANALYSIS_CYCLE[i % ANALYSIS_CYCLE.length],
    note: "",
  }));

const PHOTO_CAPTIONS = [
  tx("общий вид", "umumiy koʻrinish", "general view"),
  tx("крупный план с масштабом", "masshtab bilan yaqin plan", "close-up with scale"),
  tx("контакт пород", "jinslar kontakti", "rock contact"),
  tx("замер на плоскости", "tekislikda oʻlchash", "measuring a plane"),
  tx("образец на месте отбора", "namuna olingan joyda", "sample in place"),
  tx("панорама участка", "uchastka panoramasi", "site panorama"),
];
const photosOf = (n) => Array.from({ length: n }, (_, i) => ({ id: `ph${i + 1}`, caption: PHOTO_CAPTIONS[i % PHOTO_CAPTIONS.length] }));

// date — местное время в ISO без часового пояса, показывается как есть.
// project — id проекта, author — id участника из team.
// Текстовые поля — { ru, uz, en } только для наглядности демо; введённые пользователем — строки.
export const records = [
  {
    id: "GN-0143", date: "2026-10-24T14:32", type: "outcrop", project: "a", author: 1,
    coords: { lat: 41.31234, lon: 69.24012, acc: 4, alt: 812 }, datum: "wgs84",
    place: tx("Правый борт сая, 300 м выше моста. Ясно, обнажённость хорошая.", "Say oʻng qirgʻogʻi, koʻprikdan 300 m yuqorida. Ochiq havo, ochilganlik yaxshi.", "Right bank of the creek, 300 m above the bridge. Clear, good exposure."),
    rock: tx("известняк, серый, мелкозернистый", "ohaktosh, kulrang, mayda donador", "limestone, grey, fine-grained"),
    details: {
      color: tx("серый / тёмно-серый", "kulrang / toʻq kulrang", "grey / dark grey"), grain: "fine", texture: "layered",
      minerals: tx("кальцит, примесь доломита", "kalsit, dolomit aralashmasi", "calcite, minor dolomite"), weathering: "slight",
      alteration: tx("кальцитовые прожилки до 2 мм", "2 mm gacha kalsit tomirchalari", "calcite veinlets up to 2 mm"),
      fossils: tx("обломки брахиопод", "braxiopoda boʻlaklari", "brachiopod fragments"),
    },
    measurements: ms(["S0 045/32", "J1 130/78", "J2 210/65", "S0 048/30", "J1 128/80", "L 095/12"]),
    samples: samplesOf("GN-0143", 2), photos: photosOf(5),
    unit: tx("Нижнекаменноугольные известняки", "Quyi toshkoʻmir ohaktoshlari", "Lower Carboniferous limestones"),
    contacts: tx("Согласный контакт с песчаниками в 20 м к СВ", "Shimoli-sharqda 20 m da qumtoshlar bilan mos kontakt", "Conformable contact with sandstones 20 m to the NE"),
    summary: tx("Моноклиналь с падением на СВ под 30°. Две системы трещин. Проверить контакт с песчаниками на соседнем профиле.", "Shimoli-sharqqa 30° qiyalikdagi monoklinal. Ikki tizim yoriqlar. Qoʻshni profilda qumtoshlar bilan kontaktni tekshirish.", "Monocline dipping NE at 30°. Two joint sets. Check the sandstone contact on the next profile."),
    favorite: true,
  },
  {
    id: "GN-0142", date: "2026-10-24T13:50", type: "attitude", project: "a", author: 1,
    coords: { lat: 41.31102, lon: 69.23877, acc: 3, alt: 805 }, datum: "wgs84",
    place: tx("Коренной выход у тропы", "Soʻqmoq yonidagi tub jins chiqishi", "Bedrock exposure by the trail"),
    rock: tx("песчаник", "qumtosh", "sandstone"),
    details: { color: tx("жёлто-серый", "sargʻish-kulrang", "yellowish grey"), grain: "medium", texture: "layered", minerals: tx("кварц, полевой шпат", "kvars, dala shpati", "quartz, feldspar"), weathering: "moderate", alteration: "", fossils: "" },
    measurements: ms(["S0 052/28", "S0 049/31", "S0 055/26", "S0 050/29", "J1 140/75", "J1 136/79", "J1 143/72", "J2 205/60", "J2 210/58", "L 080/14"]),
    instrument: "compass", declination: 5.2, azRef: "magnetic",
    samples: [], photos: photosOf(1), unit: "", contacts: "",
    summary: tx("Слоистость выдержанная, две системы трещин. Азимуты магнитные, склонение +5,2°.", "Qatlamlanish barqaror, ikki yoriqlar tizimi. Azimutlar magnit, ogʻish +5,2°.", "Consistent bedding, two joint sets. Magnetic azimuths, declination +5.2°."),
  },
  {
    id: "GN-0141", date: "2026-10-23T17:05", type: "sample", project: "b", author: 4,
    coords: { lat: 41.3089, lon: 69.23541, acc: 6, alt: 790 }, datum: "wgs84",
    place: tx("Карьер, восточная стенка", "Karyer, sharqiy devor", "Quarry, eastern wall"),
    rock: tx("гранит, розовый, крупнозернистый", "granit, pushti, yirik donador", "granite, pink, coarse-grained"),
    details: { color: tx("розовый", "pushti", "pink"), grain: "coarse", texture: "massive", minerals: tx("КПШ, кварц, биотит", "KDSh, kvars, biotit", "K-feldspar, quartz, biotite"), weathering: "fresh", alteration: "", fossils: "" },
    measurements: [],
    samples: [
      { id: "S-0141-A", kind: "rock", method: "grab", analysis: "thinSection", status: "done", weight: 1.2, length: null, lab: tx("ЦЛ, заказ 26-418", "MLab, buyurtma 26-418", "Central lab, order 26-418"), result: tx("шлиф № 112: биотитовый гранит", "shlif № 112: biotitli granit", "thin section #112: biotite granite"), note: "" },
      { id: "S-0141-B", kind: "rock", method: "chip", analysis: "chemistry", status: "sent", weight: 2.5, length: null, lab: tx("ЦЛ, заказ 26-418", "MLab, buyurtma 26-418", "Central lab, order 26-418"), result: "", note: tx("20 сколков по стенке 5 × 2 м", "5 × 2 m devordan 20 ta siniq", "20 chips over a 5 × 2 m face") },
      { id: "S-0141-C", kind: "ore", method: "channel", analysis: "chemistry", status: "taken", weight: 4.8, length: 1.5, lab: "", result: "", note: tx("кварцевая жила с пиритом", "piritli kvars tomiri", "quartz vein with pyrite") },
    ],
    photos: photosOf(3),
    unit: "", contacts: "", summary: tx("Образцы на петрографию и геохимию.", "Petrografiya va geokimyo uchun namunalar.", "Samples for petrography and geochemistry."),
    unsynced: true,
  },
  {
    id: "GN-0140", date: "2026-10-23T11:20", type: "well", project: "b", author: 2,
    coords: { lat: 41.30511, lon: 69.2298, acc: 2, alt: 784 }, datum: "wgs84",
    place: tx("Скважина С-12, профиль 3, на террасе у карьера", "S-12 qudugʻi, 3-profil, karyer yonidagi terrasada", "Borehole S-12, line 3, on the terrace by the quarry"),
    endDate: "2026-10-25T16:40",
    wellNo: "С-12", drillMethod: "core", rig: tx("УКБ-200, буровой отряд № 3", "UKB-200, 3-burgʻilash otryadi", "UKB-200 rig, drilling crew 3"),
    diameter: 76, incl: 90, wellAz: null, depthPlan: 40, depth: 36.5, waterFound: 8.2, waterLevel: 6.4,
    intervals: [
      { id: "iv1", from: 0, to: 0.4, rock: tx("почвенно-растительный слой", "tuproq-oʻsimlik qatlami", "topsoil"), desc: "", recovery: null },
      { id: "iv2", from: 0.4, to: 3.8, rock: tx("суглинок", "soz tuproq", "loam"), desc: tx("бурый, с щебнем до 20%", "qoʻngʻir, 20% gacha shagʻal", "brown, up to 20% rubble"), recovery: 70 },
      { id: "iv3", from: 3.8, to: 7.5, rock: tx("галечник", "shagʻal", "gravel"), desc: tx("галька гранитов, песчаный заполнитель", "granit shagʻali, qumli toʻldiruvchi", "granite pebbles, sandy matrix"), recovery: 45 },
      { id: "iv4", from: 7.5, to: 14.2, rock: tx("гранит выветрелый", "nurash granit", "weathered granite"), desc: tx("дресва, ожелезнение по трещинам", "dresva, yoriqlar boʻyicha temirlanish", "grus, iron staining along fractures"), recovery: 62 },
      { id: "iv5", from: 14.2, to: 22.6, rock: tx("гранит", "granit", "granite"), desc: tx("розовый, крупнозернистый, трещиноватый", "pushti, yirik donador, yoriqli", "pink, coarse-grained, fractured"), recovery: 88 },
      { id: "iv6", from: 22.6, to: 24.1, rock: tx("кварцевая жила с сульфидами", "sulfidli kvars tomiri", "quartz vein with sulphides"), desc: tx("пирит, халькопирит до 5%", "pirit, xalkopirit 5% gacha", "pyrite, chalcopyrite up to 5%"), recovery: 95 },
      { id: "iv7", from: 24.1, to: 36.5, rock: tx("гранит", "granit", "granite"), desc: tx("свежий, массивный", "yangi, massiv", "fresh, massive"), recovery: 97 },
    ],
    rock: tx("суглинок · галечник · гранит · кварцевая жила с сульфидами", "soz tuproq · shagʻal · granit · sulfidli kvars tomiri", "loam · gravel · granite · quartz vein with sulphides"),
    layers: 7, details: {},
    measurements: [],
    samples: samplesOf("GN-0140", 4, "ore").map((x, i) => ({
      ...x,
      method: "core",
      from: [14.2, 22.6, 23.3, 30][i],
      to: [15.2, 23.3, 24.1, 31][i],
      weight: [2.1, 1.6, 1.7, 2][i],
      analysis: ["chemistry", "chemistry", "chemistry", "thinSection"][i],
      status: ["done", "sent", "sent", "taken"][i],
      lab: i < 3 ? "ЦЛ, заказ 26-421" : "",
      result: i === 0 ? "Au < 0,05 г/т" : "",
    })),
    photos: photosOf(2),
    unit: "", contacts: "", summary: "", unsynced: true,
  },
  {
    id: "GN-0139", date: "2026-10-21T09:40", endDate: "2026-10-21T17:30", type: "route", project: "c", author: 1,
    routeNo: "М-7",
    track: [[41.2921, 69.2078], [41.2953, 69.2121], [41.2969, 69.2155], [41.2981, 69.2189], [41.2998, 69.2238], [41.3021, 69.2279], [41.3052, 69.2311]],
    coords: { lat: 41.2921, lon: 69.2078, acc: null, alt: null }, datum: "wgs84",
    trackKm: 2.469, place: tx("Маршрут вдоль водораздела", "Suvayirgʻich boʻylab marshrut", "Traverse along the ridge"),
    crew: tx("Каримов А., Юсупова Д.", "Karimov A., Yusupova D.", "Karimov A., Yusupova D."),
    goal: tx("Прослеживание контакта сланцев и известняков по водоразделу", "Suvayirgʻich boʻylab slanets va ohaktosh kontaktini kuzatish", "Tracing the shale–limestone contact along the ridge"),
    weather: tx("ясно, +14 °C", "ochiq, +14 °C", "clear, +14 °C"),
    rock: null, details: {}, measurements: [], samples: [], photos: photosOf(6),
    unit: "", contacts: "", summary: "",
  },
  {
    id: "GN-0138", date: "2026-10-21T16:12", type: "outcrop", project: "c", author: 1,
    routeId: "GN-0139", routePoint: 1,
    interval: tx("От начала маршрута по водоразделу — делювий, редкие высыпки сланцев.", "Marshrut boshidan suvayirgʻich boʻylab — delyuviy, kam slanets chiqishlari.", "From the start along the ridge: colluvium, scattered shale debris."),
    coords: { lat: 41.29877, lon: 69.22104, acc: 5, alt: 768 }, datum: "wgs84",
    place: "", rock: tx("сланец глинистый", "gilli slanets", "shale"),
    details: { color: "", grain: "veryFine", texture: "schistose", minerals: "", weathering: "high", alteration: "", fossils: "" },
    measurements: ms(["S1 060/35"]), samples: samplesOf("GN-0138", 1), photos: photosOf(2),
    unit: "", contacts: "", summary: "", draft: true,
  },
  {
    id: "GN-0137", date: "2026-10-21T10:03", type: "sample", project: "a", author: 3,
    coords: { lat: 41.30121, lon: 69.22655, acc: 4, alt: 774 }, datum: "wgs84",
    place: "", rock: tx("базальт", "bazalt", "basalt"),
    details: { color: tx("чёрный", "qora", "black"), grain: "fine", texture: "porous", minerals: "", weathering: "slight", alteration: "", fossils: "" },
    measurements: [], samples: samplesOf("GN-0137", 3).map((x, i) => ({ ...x, method: "grab", weight: [0.8, 1.1, 0.9][i], status: "taken" })), photos: photosOf(1),
    unit: "", contacts: "", summary: "", draft: true,
  },
  {
    id: "GN-0136", date: "2026-10-20T15:47", type: "attitude", project: "d", author: 1,
    coords: { lat: 41.29563, lon: 69.21877, acc: 3, alt: 760 }, datum: "wgs84",
    place: "", rock: tx("доломит", "dolomit", "dolomite"),
    details: { color: "", grain: "medium", texture: "massive", minerals: "", weathering: "moderate", alteration: "", fossils: "" },
    measurements: ms(["S0 038/22", "J1 118/84", "F 300/70"]), samples: [], photos: [],
    unit: "", contacts: "", summary: "", draft: true,
  },
];

// ---------- Проекты ----------

// updated: { value, unit } для Intl.RelativeTimeFormat
// members: [{ id — участник из team, role: "lead" | "member" }]
// name / description не заданы у демо-проектов — подставляются из словаря
// taskList, files и tasks (счётчики) добавляются ниже — см. withDemoExtras
const rawProjects = [
  {
    id: "a", letter: "A", status: "active", priority: "high", category: "mapping",
    start: "2026-09-01", end: "2026-11-30",
    tasks: { done: 8, total: 12, overdue: 0 }, stations: 48, measures: 132,
    members: [{ id: 1, role: "lead" }, { id: 2, role: "member" }, { id: 3, role: "member" }], budget: 45000000, updated: { value: -2, unit: "hour" },
  },
  {
    id: "b", letter: "B", status: "active", priority: "critical", category: "exploration",
    start: "2026-09-15", end: "2026-12-20",
    tasks: { done: 4, total: 10, overdue: 2 }, stations: 31, measures: 74,
    members: [{ id: 2, role: "lead" }, { id: 4, role: "member" }], budget: 120000000, updated: { value: -1, unit: "day" },
  },
  {
    id: "c", letter: "C", status: "upcoming", priority: "medium", category: "survey",
    start: "2026-12-01", end: "2027-02-28",
    tasks: { done: 0, total: 6, overdue: 0 }, stations: 0, measures: 0,
    members: [{ id: 3, role: "lead" }], budget: null, updated: { value: -3, unit: "day" },
  },
  {
    id: "d", letter: "D", status: "done", priority: "low", category: "mapping",
    start: "2026-03-01", end: "2026-06-30",
    tasks: { done: 9, total: 9, overdue: 0 }, stations: 62, measures: 210,
    members: [{ id: 1, role: "lead" }, { id: 3, role: "member" }, { id: 4, role: "member" }], budget: 30000000, updated: { value: -4, unit: "month" },
  },
  {
    id: "e", letter: "E", status: "active", priority: "medium", category: "survey",
    start: "2026-10-01", end: "2027-01-15",
    tasks: { done: 2, total: 8, overdue: 0 }, stations: 12, measures: 30,
    members: [{ id: 1, role: "lead" }, { id: 2, role: "member" }, { id: 3, role: "member" }, { id: 4, role: "member" }], budget: null, updated: { value: -5, unit: "hour" },
  },
  {
    id: "f", letter: "F", status: "archived", priority: "low", category: "exploration",
    start: "2025-05-01", end: "2025-09-30",
    tasks: { done: 7, total: 7, overdue: 0 }, stations: 40, measures: 95,
    members: [], budget: null, updated: { value: -1, unit: "year" },
  },
];

const t3 = (ru, uz, en) => ({ ru, uz, en });

const TASK_TITLES = [
  t3("Рекогносцировка участка", "Uchastkani rekognossirovka qilish", "Site reconnaissance"),
  t3("Привязка опорных точек GPS", "GPS tayanch nuqtalarini bogʻlash", "Tie in GPS control points"),
  t3("Маршрут по северному борту", "Shimoliy yon bagʻir boʻylab marshrut", "Traverse along the northern slope"),
  t3("Замеры элементов залегания", "Yotish elementlarini oʻlchash", "Measure bedding attitudes"),
  t3("Отбор штуфных образцов", "Shtuf namunalarini olish", "Collect hand specimens"),
  t3("Фотодокументация обнажений", "Ochilmalarni fotohujjatlashtirish", "Photograph the outcrops"),
  t3("Описание керна скважины", "Quduq kernini tavsiflash", "Log the well core"),
  t3("Сверка данных с топоосновой", "Maʼlumotlarni topoasos bilan solishtirish", "Check data against the base map"),
  t3("Подготовка образцов для лаборатории", "Namunalarni laboratoriyaga tayyorlash", "Prepare samples for the lab"),
  t3("Составление полевой карты", "Dala xaritasini tuzish", "Compile the field map"),
  t3("Ввод замеров в реестр", "Oʻlchovlarni reyestrga kiritish", "Enter measurements in the register"),
  t3("Полевой отчёт за сезон", "Mavsum boʻyicha dala hisoboti", "Season field report"),
];

const DEMO_FILES = [
  { name: "field-report.pdf", kind: "pdf", sizeKb: 4820 },
  { name: "work-area.kml", kind: "kml", sizeKb: 36 },
  { name: "attitudes-export.csv", kind: "csv", sizeKb: 88 },
  { name: "outcrop-photos.zip", kind: "zip", sizeKb: 156400 },
  { name: "geological-map.tif", kind: "image", sizeKb: 48200 },
  { name: "lab-samples.xlsx", kind: "xlsx", sizeKb: 212 },
  { name: "core-log-well-1.pdf", kind: "pdf", sizeKb: 2150 },
];
const FILES_PER_PROJECT = { a: 5, b: 4, c: 1, d: 7, e: 2, f: 3 };

// Даты считаем в UTC, чтобы результат не зависел от часового пояса
const toDay = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const fromDay = (ms) => new Date(ms).toISOString().slice(0, 10);
const DAY = 86400000;
// n дат, равномерно распределённых между from и to
const spread = (from, to, i, n) => fromDay(toDay(from) + Math.round(((toDay(to) - toDay(from)) * (i + 1)) / (n + 1) / DAY) * DAY);
const minIso = (a, b) => (a < b ? a : b);
const maxIso = (a, b) => (a > b ? a : b);

// Задачи и файлы демо-проекта, согласованные с его счётчиками и сроками
function withDemoExtras(p) {
  const { done, total, overdue } = p.tasks;
  const who = (i) => p.members[i % (p.members.length || 1)]?.id ?? null;
  const pastEnd = minIso(p.end, DEMO_TODAY);
  // У ещё не начатого проекта файлы загружены заранее — за месяц до «сегодня»
  const pastFrom = p.start <= DEMO_TODAY ? p.start : fromDay(toDay(DEMO_TODAY) - 30 * DAY);
  const open = total - done;
  const futureFrom = maxIso(p.start, fromDay(toDay(DEMO_TODAY) + 3 * DAY));

  const taskList = Array.from({ length: total }, (_, i) => {
    const base = { id: `${p.id}-t${i + 1}`, title: TASK_TITLES[i % TASK_TITLES.length], assignee: who(i) };
    if (i < done) {
      const due = spread(pastFrom, pastEnd, i, done);
      return { ...base, status: "done", due, doneAt: `${due}T17:00` };
    }
    const k = i - done;
    if (k < overdue) return { ...base, status: "doing", due: fromDay(toDay(DEMO_TODAY) - (k + 1) * 4 * DAY) };
    return { ...base, status: k === overdue && p.status === "active" ? "doing" : "todo", due: spread(futureFrom, p.end, k - overdue, open - overdue) };
  });

  const files = DEMO_FILES.slice(0, FILES_PER_PROJECT[p.id] ?? 0).map((f, i, all) => ({
    id: `${p.id}-f${i + 1}`,
    ...f,
    author: who(i + 1),
    at: `${spread(pastFrom, pastEnd, i, all.length)}T${String(10 + i).padStart(2, "0")}:15`,
  }));

  return { ...p, workspace: DEMO_ORG, taskList, files, tasks: taskCounts(taskList) };
}

export const projects = rawProjects.map(withDemoExtras);

// ---------- Тикеты ----------

const txt = (ru, uz, en) => ({ ru, uz, en });

// updated / at: { value, unit } для Intl.RelativeTimeFormat
export const tickets = [
  {
    id: 1027, category: "sync", priority: "high", status: "in_progress",
    subject: txt("Записи не синхронизируются после работы офлайн", "Oflayn ishdan keyin yozuvlar sinxronlanmayapti", "Records don't sync after working offline"),
    updated: { value: -3, unit: "hour" }, record: "GN-0141",
    messages: [
      { from: "me", at: { value: -1, unit: "day" }, text: txt("После возвращения в сеть две записи остались со статусом «Не синхронизировано».", "Tarmoqqa qaytgandan keyin ikkita yozuv «Sinxronlanmagan» holatida qoldi.", "After going back online, two records are still marked “Not synced”.") },
      { from: "support", at: { value: -3, unit: "hour" }, text: txt("Спасибо! Проверяем журнал синхронизации, ответим сегодня.", "Rahmat! Sinxronlash jurnalini tekshiryapmiz, bugun javob beramiz.", "Thanks! We're checking the sync log and will reply today.") },
    ],
  },
  {
    id: 1026, category: "question", priority: "normal", status: "waiting",
    subject: txt("Как экспортировать замеры в KML?", "Oʻlchovlarni KML formatiga qanday eksport qilish mumkin?", "How do I export measurements to KML?"),
    updated: { value: -1, unit: "day" },
    messages: [
      { from: "me", at: { value: -2, unit: "day" }, text: txt("Нужно выгрузить замеры проекта A для ГИС.", "GIS uchun A loyihasi oʻlchovlarini yuklab olish kerak.", "I need to export project A measurements for GIS.") },
      { from: "support", at: { value: -1, unit: "day" }, text: txt("Откройте «Записи» → «Экспорт» → KML. Уточните, нужны ли фото в выгрузке?", "«Yozuvlar» → «Eksport» → KML ni oching. Eksportda foto kerakmi?", "Open Records → Export → KML. Do you need photos in the export?") },
    ],
  },
  {
    id: 1025, category: "feature", priority: "low", status: "open",
    subject: txt("Добавить стереосетку в карточку записи", "Yozuv kartochkasiga stereotoʻr qoʻshish", "Add a stereonet to the record card"),
    updated: { value: -3, unit: "day" },
    messages: [
      { from: "me", at: { value: -3, unit: "day" }, text: txt("Было бы удобно видеть замеры на стереосетке прямо в записи.", "Oʻlchovlarni toʻgʻridan-toʻgʻri yozuvda stereotoʻrda koʻrish qulay boʻlardi.", "It would be handy to see measurements on a stereonet right in the record.") },
    ],
  },
  {
    id: 1024, category: "bug", priority: "normal", status: "closed",
    subject: txt("Неверная точность GPS в таблице", "Jadvalda GPS aniqligi notoʻgʻri", "Wrong GPS accuracy in the table"),
    updated: { value: -2, unit: "week" },
    messages: [
      { from: "me", at: { value: -3, unit: "week" }, text: txt("В таблице показывается ±0 м для всех точек.", "Jadvalda barcha nuqtalar uchun ±0 m koʻrsatilmoqda.", "The table shows ±0 m for every point.") },
      { from: "support", at: { value: -2, unit: "week" }, text: txt("Исправлено в версии 0.4.2. Спасибо за сообщение!", "0.4.2 versiyada tuzatildi. Xabaringiz uchun rahmat!", "Fixed in version 0.4.2. Thanks for reporting!") },
    ],
  },
];

// ---------- Настройки ----------

export const team = [
  { id: 1, role: "owner", status: "active", me: true },
  { id: 2, role: "admin", status: "active" },
  { id: 3, role: "member", status: "active" },
  { id: 4, role: "member", status: "active" },
  { id: 5, role: "viewer", status: "invited" },
];

// ---------- Пространства и приглашения ----------

const wsText = (ru, uz, en) => ({ ru, uz, en });

const demoOrgWorkspace = {
  id: DEMO_ORG,
  kind: "org",
  name: wsText("Полевая партия №3", "3-son dala partiyasi", "Field Party No. 3"),
  region: wsText("Ташкентская область", "Toshkent viloyati", "Tashkent Region"),
  description: "",
  members: team.map(({ id, role, status }) => ({ id, role, status })),
};

const kafedra = {
  id: "org-kafedra",
  name: wsText("Кафедра региональной геологии", "Mintaqaviy geologiya kafedrasi", "Department of Regional Geology"),
  region: wsText("Ташкент", "Toshkent", "Tashkent"),
};
const north = {
  id: "org-north",
  name: wsText("Поисковый отряд «Север»", "«Shimol» qidiruv otryadi", "“North” Prospecting Team"),
  region: wsText("Наманганская область", "Namangan viloyati", "Namangan Region"),
};

// Состояние демо-пользователя: личное пространство + демо-организация, два входящих приглашения.
// from — кто пригласил (номер участника), members — сколько человек в организации.
export const workspaceSeed = {
  account: null,
  current: DEMO_ORG,
  workspaces: [
    { id: "personal", kind: "personal", name: "", region: "", description: "", members: [{ id: 1, role: "owner", status: "active" }] },
    demoOrgWorkspace,
  ],
  invitations: [
    { id: "inv-kafedra", workspace: kafedra, from: 7, role: "member", members: 12, at: "2026-11-12T10:15" },
    { id: "inv-north", workspace: north, from: 9, role: "viewer", members: 4, at: "2026-11-10T16:40" },
  ],
};

// После регистрации: только личное пространство; демо-организация приглашает нового участника
export function seedForNewAccount(account, personalId) {
  return {
    account,
    current: personalId,
    workspaces: [{ id: personalId, kind: "personal", name: "", region: "", description: "", members: [{ id: 1, role: "owner", status: "active" }] }],
    invitations: [
      { id: "inv-demo", workspace: { id: DEMO_ORG, name: demoOrgWorkspace.name, region: demoOrgWorkspace.region }, from: 2, role: "member", members: 5, at: "2026-11-13T09:00" },
      { id: "inv-kafedra", workspace: kafedra, from: 7, role: "member", members: 12, at: "2026-11-12T10:15" },
    ],
  };
}

// Пространство, в которое попадает пользователь, приняв приглашение
export function workspaceFromInvitation(inv) {
  if (inv.workspace.id === DEMO_ORG) {
    // Демо-организация со всеми проектами; пригласивший администратор становится владельцем
    return {
      ...demoOrgWorkspace,
      members: demoOrgWorkspace.members.map((m) => (m.id === 1 ? { ...m, role: inv.role } : m.id === 2 ? { ...m, role: "owner" } : m)),
    };
  }
  return {
    id: inv.workspace.id,
    kind: "org",
    name: inv.workspace.name,
    region: inv.workspace.region,
    description: "",
    members: [
      { id: inv.from, role: "owner", status: "active" },
      { id: 1, role: inv.role, status: "active" },
    ],
  };
}

export const usage = {
  storage: { used: 3.2, limit: 5 },
  members: { used: 8, limit: 10 },
  projects: { used: 6, limit: 10 },
};

// ---------- Библиотека ----------

// Названия, авторы, описания и теги — пользовательский контент, на языке самого документа.
// Авторы вымышленные: это демо-данные.
export const documents = [
  {
    id: 1, section: "literature", topic: "petrology", format: "pdf", lang: "ru", year: 2021, pages: 320, sizeMb: 24, saved: true, offline: true,
    title: "Петрография магматических пород: практикум по шлифам", authors: "А. Р. Каримов, Н. В. Лебедева",
    description: "Определение породообразующих минералов в шлифах, структуры и текстуры магматических пород. Полезно при камеральной обработке образцов.",
    tags: ["шлифы", "микроскопия"],
  },
  {
    id: 2, section: "literature", topic: "structural", format: "pdf", lang: "en", year: 2018, pages: 210, sizeMb: 15,
    title: "Field Methods in Structural Geology", authors: "J. M. Harlow",
    description: "Measuring planes and lines with a compass, plotting on a stereonet and mapping folds and faults in the field.",
    tags: ["attitudes", "stereonet"],
  },
  {
    id: 3, section: "papers", topic: "geophysics", format: "pdf", lang: "ru", year: 2020, pages: 48, sizeMb: 6, saved: true,
    title: "Гравиразведка при поисках рудных тел в Кызылкумах", authors: "Д. С. Юсупов",
    description: "Опыт применения детальной гравиразведки для выделения рудоконтролирующих структур в пустынных районах.",
    tags: ["гравиразведка", "Кызылкум"],
  },
  {
    id: 4, section: "literature", topic: "cartography", format: "map", lang: "uz", year: 2015, pages: 1, sizeMb: 38, offline: true,
    title: "Toshkent viloyati geologik xaritasi, 1:200 000", authors: "O. T. Rahimov",
    description: "Viloyatning umumlashtirilgan geologik xaritasi: stratigrafiya, intruziyalar va asosiy yoriqlar.",
    tags: ["GIS", "xarita"],
  },
  {
    id: 5, section: "literature", topic: "minerals", format: "pdf", lang: "ru", year: 2019, pages: 512, sizeMb: 41,
    title: "Определитель минералов для полевых работ", authors: "И. П. Сорокин",
    description: "Диагностика минералов по внешним признакам: цвет, блеск, твёрдость, спайность. Таблицы для быстрого определения в поле.",
    tags: ["минералы", "определитель"],
  },
  {
    id: 6, section: "literature", topic: "methods", format: "pdf", lang: "uz", year: 2022, pages: 96, sizeMb: 8, saved: true,
    title: "Dala geologik kuzatuvlari metodikasi", authors: "S. B. Normatov",
    description: "Marshrut kuzatuvlari, nuqtalarni hujjatlashtirish, namuna olish va dala kundaligini yuritish boʻyicha qoʻllanma.",
    tags: ["dala ishlari", "metodika"],
  },
  {
    id: 7, section: "papers", topic: "structural", format: "table", lang: "en", year: 2023, pages: 12, sizeMb: 2,
    title: "Joint orientation dataset, Chatkal Range", authors: "L. Kim, R. Ortiz",
    description: "Over 1,800 joint and fault measurements with coordinates, collected in 2019–2022.",
    tags: ["dataset", "joints"],
  },
  {
    id: 8, section: "mine", topic: "petrology", format: "table", lang: "ru", year: 2026, pages: 3, sizeMb: 1,
    title: "Сводная таблица образцов, сезон 2026", authors: "Полевая партия №3",
    description: "Все образцы сезона с номерами, точками отбора и видами анализов.",
    tags: ["образцы", "сезон 2026"],
  },
  {
    id: 9, section: "papers", topic: "minerals", format: "pdf", lang: "en", year: 2024, pages: 34, sizeMb: 5,
    title: "Gold–quartz veins of the Western Tien Shan: a review", authors: "M. Abdullaev, P. Novak",
    description: "Review of vein morphology, host rocks and structural controls of gold–quartz mineralisation.",
    tags: ["gold", "veins"],
  },
];

// ---------- Карта ----------

// Импортированные слои карты (демо). Названия — пользовательский текст.
const line = (props, coords) => ({ type: "Feature", properties: props, geometry: { type: "LineString", coordinates: coords } });
export const demoMapLayers = [
  {
    id: "L-faults", name: "Разломы_участок", format: "geojson", project: "a", author: 2, createdAt: "2026-10-24T18:10",
    color: "#cf222e", weight: 3, opacity: 100, visible: true, labelField: "name",
    data: {
      type: "FeatureCollection",
      features: [
        line({ id: "F-12", name: "Разлом Северный", kind: "сброс", dip: "210/65", age: "K" }, [[69.2165, 41.3192], [69.2262, 41.3165], [69.2371, 41.3149], [69.2478, 41.3121]]),
        line({ id: "F-13", name: "Разлом Южный", kind: "взброс", dip: "030/70", age: "P" }, [[69.2128, 41.2938], [69.2226, 41.2972], [69.2319, 41.2991], [69.2433, 41.3034]]),
        line({ id: "F-14", name: "Разлом Малый", kind: "сдвиг", dip: "300/85", age: "N" }, [[69.2304, 41.3121], [69.2335, 41.3069], [69.2352, 41.3012]]),
      ],
    },
  },
  {
    id: "L-track", name: "Маршрут_2026-10-22", format: "gpx", project: "c", author: 1, createdAt: "2026-10-22T19:40",
    color: "#2f6fdb", weight: 3, opacity: 90, visible: true, labelField: "name",
    data: {
      type: "FeatureCollection",
      features: [
        line({ name: "Водораздел" }, [[69.2078, 41.2921], [69.2121, 41.2953], [69.2155, 41.2969], [69.2189, 41.2981], [69.2238, 41.2998], [69.2279, 41.3021], [69.2311, 41.3052]]),
      ],
    },
  },
];
