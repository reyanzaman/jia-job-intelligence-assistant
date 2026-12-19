"""Skill vocabulary, free keyword extraction, project templates and Malaysian geo lookup.

Skill extraction is deterministic (regex over a curated vocabulary): it costs nothing,
gives the same answer every time, and doubles as the "no invented skills" check.
"""
import math
import re

# canonical skill -> aliases (lowercase). Ambiguous words ("go", "r", "spring") are left out on purpose.
SKILLS = {
    "python": ["python"], "java": ["java"], "javascript": ["javascript", "js", "es6"],
    "typescript": ["typescript"], "c++": ["c++", "cpp"], "c#": ["c#", "csharp"],
    "php": ["php", "laravel"], "kotlin": ["kotlin"], "swift": ["swift", "swiftui"], "golang": ["golang"],
    "sql": ["sql", "t-sql", "pl/sql"], "mysql": ["mysql"], "postgresql": ["postgresql", "postgres"],
    "mongodb": ["mongodb", "mongo"], "redis": ["redis"],
    "html": ["html", "html5"], "css": ["css", "css3", "tailwind", "sass", "bootstrap"],
    "react": ["react", "react.js", "reactjs", "react js", "next.js", "nextjs", "next js"], "angular": ["angular"], "vue": ["vue", "vue.js", "vuejs"],
    "node.js": ["node.js", "nodejs", "node"], "express": ["express", "express.js"],
    "django": ["django"], "flask": ["flask"], "fastapi": ["fastapi"], "spring boot": ["spring boot", "springboot"],
    ".net": [".net", "asp.net", "dotnet"], "flutter": ["flutter", "dart", "flutterflow"], "react native": ["react native"],
    "android": ["android"], "ios": ["ios"],
    "web development": ["web development", "web developer", "full stack", "full-stack", "fullstack", "front-end development",
                        "frontend development", "back-end development", "backend development"],
    "mobile development": ["mobile app development", "mobile development", "mobile apps", "app development"],
    "rest api": ["rest api", "rest apis", "restful", "api development", "apis"], "graphql": ["graphql"],
    "git": ["git", "github", "gitlab", "version control"], "docker": ["docker", "containers", "containerization"],
    "kubernetes": ["kubernetes", "k8s"], "aws": ["aws", "amazon web services"], "azure": ["azure"],
    "gcp": ["gcp", "google cloud"], "linux": ["linux", "unix", "bash", "shell scripting"],
    "ci/cd": ["ci/cd", "cicd", "jenkins", "github actions", "devops"],
    "testing": ["unit testing", "unit test", "unit tests", "pytest", "jest", "selenium", "automated testing", "qa testing"],
    "artificial intelligence": ["artificial intelligence", "ai"],
    "machine learning": ["machine learning", "ml"], "deep learning": ["deep learning", "neural network", "neural networks"],
    "pytorch": ["pytorch"], "tensorflow": ["tensorflow", "keras"], "scikit-learn": ["scikit-learn", "sklearn"],
    "nlp": ["nlp", "natural language processing"], "computer vision": ["computer vision", "opencv", "image processing"],
    "llm": ["llm", "llms", "large language model", "large language models", "generative ai", "genai", "prompt engineering", "rag", "langchain"],
    "data analysis": ["data analysis", "data analytics", "data analyst", "analytics"],
    "pandas": ["pandas"], "numpy": ["numpy"], "statistics": ["statistics", "statistical", "regression"],
    "excel": ["excel", "microsoft excel", "ms excel", "spreadsheets", "google sheets"],
    "power bi": ["power bi", "powerbi"], "tableau": ["tableau"], "etl": ["etl", "data pipeline", "data pipelines", "airflow"],
    "spark": ["spark", "pyspark", "hadoop"],
    "figma": ["figma"], "ui/ux": ["ui/ux", "ux", "ui design", "user experience", "user interface design", "wireframing", "prototyping"],
    "photoshop": ["photoshop", "adobe photoshop"], "illustrator": ["illustrator", "adobe illustrator"],
    "graphic design": ["graphic design", "canva", "adobe creative cloud", "creative cloud", "indesign"],
    "animation": ["animation", "motion graphics", "framer motion"],
    "3d modelling": ["3d modelling", "3d modeling", "3d rendering", "blender", "3ds max", "maya"],
    "ms office": ["ms office", "microsoft office", "office 365", "microsoft 365", "powerpoint", "ms word", "microsoft word"],
    "video editing": ["video editing", "premiere pro", "after effects", "capcut", "final cut"],
    "seo": ["seo", "search engine optimization", "search engine optimisation"],
    "social media": ["social media", "social media marketing", "instagram", "tiktok"],
    "content writing": ["content writing", "copywriting", "content creation", "blog writing"],
    "digital marketing": ["digital marketing", "google ads", "meta ads", "facebook ads", "email marketing"],
    "accounting": ["accounting", "bookkeeping", "accounts payable", "accounts receivable", "audit", "auditing"],
    "financial analysis": ["financial analysis", "financial modelling", "financial modeling", "valuation", "budgeting"],
    "sales": ["sales", "business development", "lead generation"], "customer service": ["customer service", "customer support"],
    "project management": ["project management", "jira", "agile", "scrum", "kanban"],
    "cybersecurity": ["cybersecurity", "cyber security", "penetration testing", "network security", "information security"],
    "networking": ["networking", "tcp/ip", "ccna", "network administration"],
    "embedded": ["embedded systems", "embedded software", "firmware", "arduino", "raspberry pi", "microcontroller", "iot"],
    "autocad": ["autocad"], "solidworks": ["solidworks"], "matlab": ["matlab", "simulink"],
    "mandarin": ["mandarin", "chinese speaking", "chinese-speaking", "putonghua"],
    "bahasa malaysia": ["bahasa malaysia", "bahasa melayu", "malay language"],
}

_ALIAS = sorted(((a, c) for c, al in SKILLS.items() for a in al), key=lambda x: -len(x[0]))
_PATTERNS = [(re.compile(r"(?<![\w+#.])" + re.escape(a) + r"(?![\w+#])", re.I), c) for a, c in _ALIAS]


_NICE = {"sql": "SQL", "mysql": "MySQL", "postgresql": "PostgreSQL", "html": "HTML", "css": "CSS", "aws": "AWS",
         "gcp": "Google Cloud", "rest api": "REST APIs", "ci/cd": "CI/CD", "nlp": "NLP", "llm": "LLMs / Generative AI",
         "ui/ux": "UI/UX", "seo": "SEO", "ios": "iOS", "node.js": "Node.js", "c++": "C++", "c#": "C#", ".net": ".NET",
         "php": "PHP", "mongodb": "MongoDB", "graphql": "GraphQL", "javascript": "JavaScript", "typescript": "TypeScript",
         "fastapi": "FastAPI", "pytorch": "PyTorch", "tensorflow": "TensorFlow", "scikit-learn": "scikit-learn",
         "numpy": "NumPy", "power bi": "Power BI", "etl": "ETL", "autocad": "AutoCAD", "solidworks": "SolidWorks",
         "matlab": "MATLAB", "golang": "Go", "ci": "CI", "ms office": "MS Office", "3d modelling": "3D Modelling",
         "artificial intelligence": "AI"}


def nice(c: str) -> str:
    """Display name for a canonical skill."""
    return _NICE.get(c, c if not c.islower() else c.title())


def canon(name: str) -> str | None:
    """Map a free-text skill name to its canonical form, or None if unknown."""
    n = name.strip().lower()
    for a, c in _ALIAS:
        if n == a or n == c:
            return c
    return None


def scan(text: str) -> set[str]:
    """All canonical skills mentioned in text."""
    return {c for p, c in _PATTERNS if p.search(text or "")}


def scan_with_evidence(text: str) -> dict[str, str]:
    """Canonical skill -> first line of text that mentions it (the evidence)."""
    out: dict[str, str] = {}
    for line in (text or "").splitlines():
        line = line.strip()
        if not line:
            continue
        for p, c in _PATTERNS:
            if c not in out and p.search(line):
                out[c] = line[:160]
    return out


# Portfolio projects. Each one teaches a bundle of skills that employers ask for together.
# "weekends" is JIA's own effort ESTIMATE for a student working part-time (no source); only the v1 page shows it.
PROJECTS = [
    {"id": "rest-api", "title": "Deployed REST API with auth and tests", "weekends": 2,
     "skills": ["python", "fastapi", "postgresql", "docker", "rest api", "git", "testing"]},
    {"id": "fullstack", "title": "Full-stack web app (React + Node) with a real user flow", "weekends": 3,
     "skills": ["react", "typescript", "node.js", "express", "mongodb", "html", "css", "git"]},
    {"id": "rag-bot", "title": "RAG chatbot over real documents, deployed", "weekends": 2,
     "skills": ["python", "llm", "nlp", "fastapi", "docker"]},
    {"id": "ml-service", "title": "ML prediction model served behind an API", "weekends": 2,
     "skills": ["python", "machine learning", "scikit-learn", "pandas", "numpy", "statistics"]},
    {"id": "bi-dashboard", "title": "Business dashboard from a public Malaysian dataset", "weekends": 1,
     "skills": ["sql", "excel", "power bi", "data analysis", "statistics"]},
    {"id": "data-pipeline", "title": "Scheduled data pipeline into a cloud warehouse", "weekends": 2,
     "skills": ["python", "sql", "etl", "spark", "aws"]},
    {"id": "mobile-app", "title": "Cross-platform mobile app published as a test build", "weekends": 3,
     "skills": ["flutter", "android", "ios", "rest api", "git"]},
    {"id": "cloud-cicd", "title": "Containerised app with CI/CD to the cloud", "weekends": 2,
     "skills": ["docker", "kubernetes", "aws", "ci/cd", "linux"]},
    {"id": "java-service", "title": "Spring Boot service with a database and tests", "weekends": 2,
     "skills": ["java", "spring boot", "mysql", "rest api", "testing"]},
    {"id": "marketing-case", "title": "Run and measure a real social media campaign", "weekends": 2,
     "skills": ["digital marketing", "seo", "social media", "content writing", "data analysis"]},
    {"id": "ux-case", "title": "UX case study: redesign a real Malaysian app", "weekends": 2,
     "skills": ["figma", "ui/ux", "html", "css"]},
    {"id": "fin-model", "title": "Financial model of a Bursa-listed company", "weekends": 1,
     "skills": ["excel", "financial analysis", "accounting"]},
    {"id": "cv-demo", "title": "Computer vision demo app (detection on live camera)", "weekends": 2,
     "skills": ["python", "computer vision", "deep learning", "pytorch"]},
    {"id": "security-lab", "title": "Home security lab with written pentest report", "weekends": 2,
     "skills": ["cybersecurity", "linux", "networking"]},
]

# Approximate coordinates for common Malaysian job locations. XMUM is in Sepang.
PLACES = {
    "xmum": (2.832, 101.706), "sepang": (2.69, 101.75), "salak tinggi": (2.83, 101.73), "dengkil": (2.86, 101.68),
    "cyberjaya": (2.92, 101.65), "putrajaya": (2.93, 101.69), "bangi": (2.96, 101.78), "kajang": (2.99, 101.79),
    "puchong": (3.03, 101.62), "seri kembangan": (3.02, 101.71), "serdang": (3.0, 101.71),
    "subang": (3.08, 101.58), "petaling jaya": (3.11, 101.61), "pj": (3.11, 101.61), "shah alam": (3.07, 101.52),
    "klang": (3.04, 101.45), "kuala lumpur": (3.14, 101.69), "kl": (3.14, 101.69), "bangsar": (3.13, 101.67),
    "mont kiara": (3.17, 101.65), "damansara": (3.15, 101.62), "cheras": (3.09, 101.74), "ampang": (3.15, 101.76),
    "selangor": (3.07, 101.52), "seremban": (2.73, 101.94), "nilai": (2.82, 101.8), "melaka": (2.19, 102.25),
    "malacca": (2.19, 102.25), "johor bahru": (1.49, 103.74), "johor": (1.49, 103.74), "ipoh": (4.6, 101.08),
    "penang": (5.41, 100.33), "george town": (5.41, 100.33), "bayan lepas": (5.3, 100.27), "kuantan": (3.82, 103.33),
    "kota kinabalu": (5.98, 116.07), "kuching": (1.55, 110.36),
}


def locate(place: str) -> tuple[float, float] | None:
    """Coordinates of the first known place named in the text (so 'XMUM, Sepang' resolves to XMUM)."""
    p = (place or "").lower()
    hits = [(m.start(), -len(name), name) for name in PLACES for m in [re.search(r"\b" + re.escape(name) + r"\b", p)] if m]
    return PLACES[min(hits)[2]] if hits else None


def km(a: tuple[float, float], b: tuple[float, float]) -> float:
    """Great-circle distance in km."""
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


SCAM_RULES = [
    (r"registration fee|deposit|pay (a |an )?(fee|upfront)|upfront (fee|payment)|training fee", "asks you to pay"),
    (r"telegram|whatsapp only|contact (us )?(via|on) whatsapp", "contact only through Telegram/WhatsApp"),
    (r"like (videos|posts)|task[- ]based|commission per task|click (ads|links)", "'task' pay pattern used by job scams"),
    (r"earn (up to )?rm ?\d{3,}[^.]{0,20}(per|a) (day|hour)", "unrealistic pay promise"),
    (r"no (experience|interview) (needed|required).{0,40}(earn|income)", "'no experience, high income' pitch"),
]


def scam_flags(text: str) -> list[str]:
    return [why for pat, why in SCAM_RULES if re.search(pat, text or "", re.I)]
