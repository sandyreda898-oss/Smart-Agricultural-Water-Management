export function greetName(user) {
  if (!user) return 'أستاذ';
  const roleMap = {
    farmer: 'أستاذ',
    engineer: 'مهندس',
    researcher: 'باحث',
    customer: 'أستاذ',
    driver: 'أستاذ',
    trader: 'أستاذ',
    other: 'أستاذ',
  };
  const prefix = roleMap[user.role] || 'أستاذ';
  const first = (user.full_name || '').trim().split(/\s+/)[0] || '';
  return first ? `${prefix} ${first}` : prefix;
}

export function speak(text, voiceGender = 'male', onStatus) {
  try {
    const synth = window.speechSynthesis;
    if (!synth || !text || typeof window.SpeechSynthesisUtterance !== 'function') {
      onStatus?.('المتصفح لا يدعم تشغيل الصوت.');
      return false;
    }
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ar-EG';
    utter.rate = 0.98;
    utter.pitch = voiceGender === 'female' ? 1.18 : 0.92;
    utter.volume = 1;

    const voices = synth.getVoices() || [];
    const arVoices = voices.filter((voice) => voice.lang && voice.lang.toLowerCase().startsWith('ar'));
    const genderArabic = voiceGender === 'female'
      ? arVoices.find((voice) => /female|woman|salma|hoda|laila|zariyah/i.test(voice.name))
      : arVoices.find((voice) => /male|man|tarik|hamed|maged|naayf/i.test(voice.name));
    const deviceGender = voiceGender === 'female'
      ? voices.find((voice) => /female|woman|zira|susan|sara/i.test(voice.name))
      : voices.find((voice) => /male|man|david|mark|guy/i.test(voice.name));
    const selectedVoice = genderArabic || arVoices.find((voice) => voice.lang.toLowerCase() === 'ar-eg') || arVoices[0] || deviceGender || voices.find((voice) => voice.default) || voices[0];
    if (selectedVoice) {
      utter.voice = selectedVoice;
      // If the device has no Arabic voice, use an installed voice so the browser
      // still produces audio instead of queuing an unsupported locale silently.
      if (!arVoices.length && selectedVoice.lang) utter.lang = selectedVoice.lang;
    }
    utter.onstart = () => onStatus?.(arVoices.length ? 'جاري تشغيل الصوت العربي…' : 'لا يوجد صوت عربي مثبت؛ يجري التشغيل بالصوت المتاح على الجهاز.');
    utter.onend = () => onStatus?.('');
    utter.onerror = () => onStatus?.('تعذر تشغيل الصوت. تأكدي من صوت الجهاز أو اختاري صوتًا عربيًا مثبتًا.');

    // Queue the utterance synchronously in the click handler. Waiting for
    // voiceschanged can lose the browser's user-gesture audio permission.
    synth.cancel();
    synth.speak(utter);
    synth.resume();
    window.setTimeout(() => { if (synth.paused) synth.resume(); }, 120);
    return true;
  } catch (_) {
    onStatus?.('تعذر تشغيل الصوت من المتصفح.');
    return false;
  }
}

export function listen(onResult, onEnd) {
  try {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return false;
    const rec = new SR();
    rec.lang = 'ar-EG';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript || '';
      if (transcript && onResult) onResult(transcript);
    };
    rec.onend = () => {
      if (onEnd) onEnd();
    };
    rec.onerror = () => {
      if (onEnd) onEnd();
    };
    rec.start();
    return true;
  } catch (_) {
    return false;
  }
}
