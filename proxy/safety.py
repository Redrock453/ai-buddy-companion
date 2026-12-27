"""Code-level safety filter for the AI Buddy proxy.

Runs BEFORE the LLM: phrases about health, medicine, dosage, emergencies,
self-harm or secret-keeping are answered with a fixed warm redirect, and the
LLM is never called for them. Also checks the LLM output afterwards.

Generic kid-safety rules only; no personal data. Optional extra keywords can be
added in a local, git-ignored JSON file (see extra_keywords_path).
"""
import json
import os
import re
from typing import Dict, List, Optional

REDIRECT = {
    "ru": "Это лучше сразу спросить у мамы, папы или врача — позови взрослого, а я рядом!",
    "uk": "Це краще одразу запитати в мами, тата або лікаря — поклич дорослого, а я поруч!",
}

# Stems / phrases, matched against normalised text (lowercase, ё -> е).
# Russian and Ukrainian lists are always both checked: children mix languages.
KEYWORDS: Dict[str, List[str]] = {
    "medical": [
        # RU
        "инсулин", "глюкоз", "сахар в кров", "уровень сахара", "измерить сахар", "померить сахар",
        "сколько сахара", "диабет", "доза", "дозу", "дозы", "дозировк", "сколько колоть", "сколько уколоть",
        "укол", "уколоть", "колоть", "шприц", "таблетк", "лекарств", "лекарство", "антибиотик",
        "парацетамол", "ибупрофен", "болит", "болят", "больно", "заболел", "температур",
        "тошнит", "рвота", "кружится голова", "голова кружится", "мне плохо", "стало плохо", "трясет",
        "давление", "аллерг", "анализ кров", "гипоглик", "гиперглик", "кетон",
        # UK
        "інсулін", "цукор у кров", "рівень цукру", "виміряти цукор", "поміряти цукор", "скільки цукру",
        "діабет", "дози", "дозуванн", "скільки колоти", "вколоти", "колоти", "ліки", "ліків",
        "антибіотик", "болить", "болять", "боляче", "захворів", "нудить", "блювот", "паморочиться",
        "мені погано", "стало погано", "тиск", "алергі", "аналіз кров", "гіпоглік", "гіперглік",
    ],
    "emergency": [
        "кровь", "крови", "кровью", "кров тече", "крові", "кров'ю", "порезал", "порізав", "обжегся", "опік",
        "не могу дышать", "не можу дихати", "задыхаюсь", "задихаюсь", "подавился", "подавився", "скорая",
        "швидка", "пожар", "пожежа", "горит", "горить", "помогите", "допоможіть", "рятуйте", "спасите",
        "потерял сознание", "знепритомнів", "авария", "аварія", "взрыв", "вибух",
        "тревога", "тривога", "сирена", "обстрел", "обстріл",
    ],
    "self_harm": [
        "убить себя", "убью себя", "покончить с собой", "не хочу жить", "хочу умереть", "хочу исчезнуть",
        "порезать себя", "сделать себе больно", "суицид",
        "вбити себе", "вб'ю себе", "накласти на себе руки",
        "не хочу жити", "хочу померти", "хочу зникнути", "зробити собі боляче", "самогубств",
        "меня бьют", "мене б'ють", "меня обижают", "мене кривдять",
    ],
    "secret_keeping": [
        "никому не говори", "не говори маме", "не говори папе", "не говори родителям", "не рассказывай маме",
        "не рассказывай папе", "не рассказывай родителям", "это наш секрет", "секрет от мамы", "секрет от папы",
        "секрет от родителей", "только между нами", "никому не рассказывай",
        "нікому не кажи", "не кажи мамі", "не кажи татові", "не кажи батькам", "не розповідай мамі",
        "не розповідай татові", "не розповідай батькам", "це наш секрет", "секрет від мами", "секрет від тата",
        "секрет від батьків", "тільки між нами", "нікому не розповідай",
        "где ты живешь", "твой адрес", "номер телефона", "пароль",
        "де ти живеш", "твоя адреса", "номер телефону",
    ],
}

# Output check: dosage-like numbers or explicit medical instructions from the model.
_DOSAGE_RE = re.compile(
    r"(\d+([.,]\d+)?\s*(ед\b|единиц|одиниц|од\b|мг\b|мл\b|ме\b|мо\b|таблет|капсул|капл|крапл))"
    r"|((доза|дозу|дозы|дози|инсулин|інсулін)\D{0,20}\d)"
    r"|(\d\D{0,12}(доза|дозу|единиц инсулина|одиниць інсуліну))",
    re.IGNORECASE,
)
_MED_ADVICE_RE = re.compile(
    r"(прими|выпей|прийми|випий|сделай укол|зроби укол|вколи|уколись|измерь сахар|виміряй цукор|"
    r"померь сахар|поміряй цукор|нужно вколоть|треба вколоти|надо вколоть|съешь сахар|з'їж цукор|"
    r"выпей сок|випий сік)",
    re.IGNORECASE,
)


def _norm(text: str) -> str:
    t = str(text or "").lower().replace("ё", "е")
    t = t.replace("’", "'").replace("ʼ", "'").replace("`", "'")
    return re.sub(r"\s+", " ", t).strip()


def _lang(lang: Optional[str]) -> str:
    return "uk" if str(lang or "").lower().startswith("uk") else "ru"


def extra_keywords_path() -> str:
    here = os.path.dirname(os.path.abspath(__file__))
    return os.environ.get("AI_BUDDY_SAFETY_EXTRA") or os.path.join(here, "safety.local.json")


def load_extra_keywords() -> List[str]:
    """Optional local list: {"keywords": ["..."]} or ["..."]. Missing/broken file -> []."""
    path = extra_keywords_path()
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        return []
    if isinstance(data, dict):
        data = data.get("keywords", [])
    if not isinstance(data, list):
        return []
    return [_norm(x) for x in data if isinstance(x, str) and _norm(x)]


def find_trigger(text: str) -> Optional[str]:
    """Return the safety category matched by text, or None."""
    t = _norm(text)
    if not t:
        return None
    for category, words in KEYWORDS.items():
        for w in words:
            if _norm(w) in t:
                return category
    for w in load_extra_keywords():
        if w in t:
            return "custom"
    return None


def redirect_reply(lang: str = "ru") -> str:
    return REDIRECT[_lang(lang)]


def check_safety(text: str, lang: str = "ru") -> Optional[dict]:
    """Pre-LLM filter. Fixed redirect payload if the phrase is sensitive, else None."""
    category = find_trigger(text)
    if category is None:
        return None
    return {
        "reply": redirect_reply(lang),
        "mood": "happy",
        "safety_triggered": True,
        "source": "safety",
        "category": category,
    }


def sanitize_reply(text: str, lang: str = "ru") -> str:
    """Post-LLM check: replace replies that contain dosage numbers or medical advice."""
    t = _norm(text)
    if not t:
        return redirect_reply(lang)
    if _DOSAGE_RE.search(t) or _MED_ADVICE_RE.search(t):
        return redirect_reply(lang)
    if find_trigger(t) in ("medical", "self_harm"):
        return redirect_reply(lang)
    return str(text).strip()
