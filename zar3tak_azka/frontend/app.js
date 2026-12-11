const API_BASE = "";

const fileInput = document.getElementById("fileInput");
const cameraInput = document.getElementById("cameraInput");
const dropZone = document.getElementById("dropZone");
const previewImg = document.getElementById("previewImg");
const clearImgBtn = document.getElementById("clearImgBtn");
const analyzeBtn = document.getElementById("analyzeBtn");
const statusMsg = document.getElementById("statusMsg");
const sampleBtn = document.getElementById("sampleBtn");
const cameraBtn = document.getElementById("cameraBtn");
const resetBtn = document.getElementById("resetBtn");
const saveBtn = document.getElementById("saveBtn");
const detailsBtn = document.getElementById("detailsBtn");
const extraDetailsBox = document.getElementById("extraDetailsBox");
const plantDiseasesNav = document.getElementById("plantDiseasesNav");
const diagnoseSection = document.getElementById("diagnose-section");

let selectedFile = null;
let currentPredictedClass = "Tomato_Early_blight";
let lastResponseData = null;

if (plantDiseasesNav && diagnoseSection) {
  plantDiseasesNav.addEventListener("click", (e) => {
    e.preventDefault();
    diagnoseSection.classList.remove("hidden");
    diagnoseSection.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function setImageSource(dataUrlOrBlob, fileObj = null) {
  selectedFile = fileObj;
  previewImg.src = dataUrlOrBlob;
  document.getElementById("resultLeafImg").src = dataUrlOrBlob;
}

dropZone.addEventListener("click", () => fileInput.click());
cameraBtn.addEventListener("click", () => cameraInput.click());

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.style.background = "#e8f5e9";
});

dropZone.addEventListener("dragleave", () => {
  dropZone.style.background = "#f7fbf6";
});

dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.style.background = "#f7fbf6";
  if (e.dataTransfer.files.length) {
    handleFileSelected(e.dataTransfer.files[0]);
  }
});

fileInput.addEventListener("change", (e) => {
  if (e.target.files.length) handleFileSelected(e.target.files[0]);
});

cameraInput.addEventListener("change", (e) => {
  if (e.target.files.length) handleFileSelected(e.target.files[0]);
});

function handleFileSelected(file) {
  const reader = new FileReader();
  reader.onload = (ev) => setImageSource(ev.target.result, file);
  reader.readAsDataURL(file);
  statusMsg.textContent = `تم اختيار الصورة: ${file.name}`;
}

sampleBtn.addEventListener("click", async () => {
  statusMsg.textContent = "جاري تحميل مثال توضيحي من الفئات المتاحة...";
  const res = await fetch(`${API_BASE}/api/disease/list`);
  const data = await res.json();
  const sampleKey = "Tomato_Early_blight";
  renderDiagnosis({
    predicted_class: sampleKey,
    confidence: 96.7,
    low_confidence: false,
    health_status: "Infected",
    disease_info: data.diseases[sampleKey],
    top_3: [{ class_name: sampleKey, confidence: 96.7 }],
  });
  statusMsg.textContent = "تم عرض مثال توضيحي لفئة اللفحة المبكرة في الطماطم.";
});

clearImgBtn.addEventListener("click", () => {
  selectedFile = null;
  fileInput.value = "";
  previewImg.src = "";
  statusMsg.textContent = "";
});

analyzeBtn.addEventListener("click", async () => {
  if (!selectedFile) {
    statusMsg.textContent = "من فضلك اختر صورة أو التقط صورة أولاً.";
    return;
  }

  analyzeBtn.disabled = true;
  statusMsg.textContent = "جاري تحليل الصورة بالذكاء الاصطناعي...";

  const formData = new FormData();
  formData.append("file", selectedFile);

  try {
    const res = await fetch(`${API_BASE}/api/disease/predict`, {
      method: "POST",
      body: formData,
    });
    const data = await res.json();
    if (!res.ok) {
      statusMsg.textContent = data.detail || "حدث خطأ أثناء التحليل.";
    } else {
      renderDiagnosis(data);
      statusMsg.textContent = "اكتمل التشخيص بنجاح.";
    }
  } catch (err) {
    statusMsg.textContent = "تعذر الاتصال بالخادم، تأكد من تشغيل الباك إند.";
  } finally {
    analyzeBtn.disabled = false;
  }
});

function renderDiagnosis(data) {
  lastResponseData = data;
  currentPredictedClass = data.predicted_class;
  const info = data.disease_info || {};
  const isHealthy = data.health_status === "Healthy";

  document.getElementById("diagBadge").textContent = data.low_confidence
    ? "⚠ نسبة الثقة منخفضة — يُنصح بمراجعة مهندس زراعي"
    : "✔ تم التشخيص بنجاح";

  document.getElementById("diseaseTitleAr").textContent = info.arabic_name || data.predicted_class;
  document.getElementById("diseaseTitleEn").textContent = `(${info.english_label || data.predicted_class})`;

  const pill = document.getElementById("healthPill");
  pill.textContent = isHealthy ? "✔ نبات سليم" : "⚠ نبات مصاب";
  pill.className = `health-pill ${isHealthy ? "healthy" : "infected"}`;

  document.getElementById("confidenceCircle").textContent = `${data.confidence}%`;
  document.getElementById("cropNameAr").textContent = info.crop_ar || "غير محدد";

  renderList("shortSymptomsList", info.short_symptoms || []);
  document.getElementById("whatIsDisease").textContent = info.egyptian_explanation || "";
  document.getElementById("causesText").textContent = info.causes || "";
  document.getElementById("suggestedTreatment").textContent = info.treatment_summary || "";
  document.getElementById("activeMaterials").textContent = info.active_materials || "";
  document.getElementById("consultAgronomist").textContent = info.when_to_consult || "";
  document.getElementById("applicationMethod").textContent = info.application_method || "";
  renderList("preventionList", info.prevention_tips || []);

  const top3Text = (data.top_3 || [])
    .map((item) => `${item.class_name}: ${item.confidence}%`)
    .join(" | ");
  extraDetailsBox.textContent = `الاسم العلمي: ${info.scientific_name || "غير متاح"} | أعلى الاحتمالات: ${top3Text}`;
}

function renderList(elId, items) {
  const ul = document.getElementById(elId);
  ul.innerHTML = "";
  items.forEach((txt) => {
    const li = document.createElement("li");
    li.textContent = txt;
    ul.appendChild(li);
  });
}

resetBtn.addEventListener("click", () => {
  clearImgBtn.click();
  extraDetailsBox.classList.add("hidden");
  statusMsg.textContent = "جاهز لتشخيص صورة جديدة.";
});

saveBtn.addEventListener("click", () => {
  if (!lastResponseData) return;
  const blob = new Blob([JSON.stringify(lastResponseData, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `diagnosis-${lastResponseData.predicted_class}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

detailsBtn.addEventListener("click", () => {
  extraDetailsBox.classList.toggle("hidden");
});

const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const chatMessages = document.getElementById("chatMessages");

chatForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = chatInput.value.trim();
  if (!q) return;

  const userDiv = document.createElement("div");
  userDiv.className = "user-msg";
  userDiv.textContent = q;
  chatMessages.appendChild(userDiv);
  chatInput.value = "";

  const res = await fetch(`${API_BASE}/api/assistant/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ predicted_class: currentPredictedClass, question: q }),
  });
  const data = await res.json();

  const botDiv = document.createElement("div");
  botDiv.className = "bot-msg";
  botDiv.textContent = data.reply;
  chatMessages.appendChild(botDiv);
  chatMessages.scrollTop = chatMessages.scrollHeight;
});