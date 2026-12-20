import re
from typing import Optional, Tuple

PAPER1_KEYWORDS = {
    "p1_u1": [
        "teaching", "teacher", "learner", "pedagogy", "andragogy", "heutagogy", "swayam",
        "mooc", "moocs", "cbcs", "outcome based", "obe", "bloom", "taxonomy", "formative",
        "summative", "rubric", "evaluation", "assessment", "classroom", "micro-teaching",
        "memory level", "understanding level", "reflective level", "gagne", "piaget",
        "vygotsky", "kohlberg", "instructional", "curriculum", "cec", "ignou", "nptel",
        "diksha", "nishtha", "parakh", "constructivist", "scaffolding", "flipped"
    ],
    "p1_u2": [
        "research", "hypothesis", "sampling", "sample", "snowball", "purposive", "stratified",
        "positivism", "post-positivism", "ethnographic", "grounded theory", "ex-post facto",
        "experimental", "descriptive research", "action research", "plagiarism", "turnitin",
        "spss", "bibliography", "apa", "mla", "chicago style", "citation", "impact factor",
        "variable", "confounding", "validity", "reliability", "triangulation", "null hypothesis",
        "type i error", "type ii error", "chi-square", "anova", "t-test", "questionnaire",
        "literature review", "thesis", "dissertation", "qualitative", "quantitative"
    ],
    "p1_u3": [
        "read the following passage", "according to the passage", "author", "writer wants",
        "central idea of the passage", "appropriate title", "inferred from the passage",
        "passage presents", "passage implies"
    ],
    "p1_u4": [
        "communication", "verbal", "non-verbal", "kinesics", "proxemics", "chronemics",
        "haptics", "paralanguage", "shannon", "weaver", "berlo", "schramm", "aristotle",
        "lasswell", "mass media", "intercultural", "grapevine", "encoding", "decoding",
        "feedback", "semantic barrier", "noise", "dyadic", "intrapersonal", "interpersonal",
        "public communication", "broadcasting", "gatekeeping", "persuasion", "rhetoric"
    ],
    "p1_u5": [
        "compound interest", "simple interest", "profit", "loss", "discount", "ratio",
        "percentage", "average", "speed", "distance", "train", "boat", "stream", "time and work",
        "piece of work", "code language", "coded as", "missing number", "next term", "series",
        "alphabet", "blood relation", "father", "mother", "sister", "brother", "age of",
        "sum of money", "area of", "perimeter", "cylinder", "cone", "fraction", "lcm", "hcf",
        "selling price", "cost price", "rupees", "₹"
    ],
    "p1_u6": [
        "square of opposition", "contradictories", "contraries", "subaltern", "subcontrary",
        "syllogism", "mood and figure", "fallacy", "ad hominem", "straw man", "slippery slope",
        "begging the question", "red herring", "equivocation", "hasty generalization",
        "post hoc", "indian logic", "pramana", "pratyaksha", "anumana", "upamana", "shabda",
        "arthapatti", "anupalabdhi", "hetvabhasa", "vyapti", "paksha", "sadhya", "hetu",
        "nyaya", "venn diagram", "logically equivalent", "deductive", "inductive",
        "categorical proposition", "all ", "some ", "no ", "non-"
    ],
    "p1_u7": [
        "data interpretation", "directions (questions 1", "following table shows",
        "bar graph", "pie chart", "line graph", "table below", "city-wise", "class-wise",
        "percentage distribution", "illiterate population"
    ],
    "p1_u8": [
        "ict", "computer", "ram", "rom", "cpu", "cache", "ssd", "hdd", "bit", "byte",
        "kilobyte", "megabyte", "gigabyte", "terabyte", "nanosecond", "picosecond",
        "microsecond", "millisecond", "internet", "intranet", "extranet", "http", "https",
        "url", "dns", "ip address", "mac address", "smtp", "pop3", "imap", "ftp", "tcp/ip",
        "wifi", "bluetooth", "malware", "phishing", "ransomware", "trojan", "keylogger",
        "firewall", "ms-excel", "excel", "spreadsheet", "sumifs", "binary", "hexadecimal",
        "octal", "ascii", "unicode", "osi", "duplex", "simplex", "scanner", "printer",
        "dpi", "operating system", "linux", "compiler", "interpreter", "open source",
        "nad", "digilocker", "e-shodhsindhu", "vidwan", "samay", "erp"
    ],
    "p1_u9": [
        "environment", "pollution", "pollutant", "ozone", "montreal protocol", "kyoto",
        "paris agreement", "rio", "stockholm", "cop2", "climate change", "greenhouse",
        "global warming", "carbon", "methane", "nitrous", "sulphur dioxide", "particulate",
        "pm2.5", "pm10", "bod", "cod", "dissolved oxygen", "eutrophication", "blue baby",
        "nitrates", "arsenic", "fluoride", "mercury", "minamata", "itai-itai", "solar",
        "wind energy", "geothermal", "biomass", "hydro", "nuclear", "renewable", "sdg",
        "mdg", "sustainable development", "biodiversity", "biosphere", "ramsar", "wetland",
        "earthquake", "tsunami", "cyclone", "disaster", "epa 1986", "international solar alliance",
        "aqi", "smog", "acid rain", "dioxin", "cfc", "halons"
    ],
    "p1_u10": [
        "higher education", "university", "universities", "ugc", "aicte", "naac", "nirf",
        "nba", "rusa", "nep 2020", "nep", "kothari", "radhakrishnan", "mudaliar",
        "wood's despatch", "macaulay", "hunter commission", "sargent", "nalanda",
        "takshashila", "vikramshila", "valabhi", "pushpagiri", "odantapuri", "gurukul",
        "deemed university", "central university", "state university", "vice chancellor",
        "chancellor", "visitor", "academic bank of credits", "heci", "nherc",
        "ancient india", "vedic", "buddhist", "charter act", "value education",
        "skill based", "vocational", "gross enrolment ratio", "ger"
    ],
}

PAPER2_KEYWORDS = {
    "p2_u1": [
        "dikw", "data, information", "information society", "knowledge economy",
        "information transfer", "shannon", "communication model", "barrier",
        "invisible college", "gatekeeper", "copyright", "patent", "trademark",
        "intellectual property", "ipr", "wipo", "rti", "right to information",
        "it act", "berne convention", "plagiarism", "open access", "creative commons",
        "fair use", "information life cycle", "scholarly communication"
    ],
    "p2_u2": [
        "five laws", "ranganathan", "first law", "second law", "third law",
        "fourth law", "fifth law", "library legislation", "public libraries act",
        "madras public", "andhra pradesh", "karnataka", "maharashtra", "west bengal",
        "delivery of books", "press and registration", "ila", "indian library association",
        "iaslic", "iatlis", "ala", "ifla", "cilip", "aslib", "sla", "fid",
        "historical", "nalanda", "saraswati mahal", "baroda", "borden", "dickinson",
        "maclaren", "sinha committee", "fizi", "kothari", "nkc", "national knowledge commission",
        "professional ethics", "librarianship"
    ],
    "p2_u3": [
        "primary source", "secondary source", "tertiary source", "documentary source",
        "non-documentary", "grogan", "hanson", "reference service", "ready reference",
        "long range", "encyclopedia", "britannica", "americana", "dictionary", "oxford",
        "yearbook", "statesman", "europa world", "almanac", "whitaker", "directory",
        "ulrich", "ulrichs", "bibliography", "bnb", "inb", "indian national bibliography",
        "abstracting", "indexing periodical", "chemical abstracts", "biological abstracts",
        "lisa", "ista", "eric", "medline", "pubmed", "scopus", "web of science",
        "patent", "standard", "trade literature", "thesis", "dissertation", "grey literature",
        "conference proceeding", "manual", "handbook", "gazetteer", "atlas", "biographical"
    ],
    "p2_u4": [
        "cas", "current awareness", "sdi", "selective dissemination", "luhn",
        "document delivery", "dds", "translation service", "referral service",
        "user study", "user education", "information literacy", "big6", "sconul",
        "acrl", "consortium", "consortia", "inflibnet", "e-shodhsindhu", "shodhganga",
        "shodhgangotri", "ugc-infonet", "indst", "delnet", "calibnet", "malibnet",
        "resource sharing", "inter-library loan", "ill", "web 2.0", "library 2.0",
        "virtual reference", "ask a librarian", "rss", "blog", "wiki", "folksonomy",
        "social bookmarking", "reprography", "alerting service"
    ],
    "p2_u5": [
        "classification", "universe of knowledge", "mode of formation", "fission",
        "fusion", "lasing", "lamination", "loose assemblage", "agglomeration",
        "distillation", "ddc", "dewey decimal", "melvil dewey", "relative index",
        "udc", "universal decimal", "otlet", "la fontaine", "colon classification",
        "cc", "pmest", "personality", "matter", "energy", "space", "time",
        "facet analysis", "fundamental categories", "canon", "postulate",
        "hospitality", "notation", "mnemonic", "apupa", "call number", "class number",
        "book number", "cutter", "bliss", "lc classification", "library of congress classification",
        "broad system of ordering", "bso", "ontology", "skos", "taxonomy"
    ],
    "p2_u6": [
        "catalogu", "catalog", "aacr", "ccc", "classified catalogue code", "rda",
        "resource description and access", "marc", "marc21", "iso 2709", "unimarc",
        "ccf", "common communication format", "dublin core", "metadata", "mets", "mods",
        "bibframe", "frbr", "frad", "frsad", "opac", "web opac", "subject heading",
        "sears list", "lcsh", "chain procedure", "precis", "popsi", "kwic", "kwoc",
        "uniterm", "thesaurus", "controlled vocabulary", "corporate author", "main entry",
        "added entry", "isbd", "isbn", "issn", "doi", "orcid", "authority control",
        "union catalogue", "indcat", "worldcat", "cutter's rules"
    ],
    "p2_u7": [
        "management", "taylor", "fayol", "henri fayol", "scientific management",
        "posdcorb", "gulick", "urwick", "maslow", "herzberg", "mcgregor", "theory x",
        "theory y", "collection development", "acquisition", "weeding", "book selection",
        "drury", "mccolvin", "kardex", "three card system", "serials control",
        "circulation", "browne", "newark", "stock verification", "preservation",
        "conservation", "binding", "budget", "ppbs", "zero based", "zbb", "line item",
        "formula budget", "pert", "cpm", "tqm", "total quality", "six sigma",
        "swot", "mbo", "peter drucker", "hrm", "job analysis", "performance appraisal",
        "annual report", "space management", "shelving"
    ],
    "p2_u8": [
        "automation", "koha", "soul", "libsys", "evergreen", "newgenlib", "ilms",
        "dspace", "eprints", "greenstone", "gsdl", "fedora", "institutional repository",
        "digital library", "digitization", "ocr", "pdf", "tiff", "jpeg", "dpi",
        "barcode", "rfid", "qr code", "smart card", "biometric", "oai-pmh",
        "z39.50", "sru", "srw", "sip2", "ncip", "computer", "cpu", "ram", "rom",
        "operating system", "linux", "unix", "windows", "dbms", "rdbms", "sql",
        "network", "lan", "wan", "man", "topology", "osi", "tcp/ip", "http",
        "cloud computing", "saas", "iaas", "paas", "semantic web", "linked data",
        "xml", "html", "json", "artificial intelligence", "machine learning", "iot",
        "blockchain", "big data", "cms", "drupal", "joomla", "wordpress", "firewall",
        "encryption", "protocol", "bandwidth", "router", "switch"
    ],
    "p2_u9": [
        "research", "bibliometric", "scientometric", "informetric", "webometric",
        "altmetric", "librametry", "lotka", "bradford", "zipf", "garfield", "eugene garfield",
        "citation analysis", "impact factor", "h-index", "g-index", "i10-index",
        "bibliographic coupling", "co-citation", "kessler", "small", "obsolescence",
        "half-life", "price's law", "hypothesis", "sampling", "random sample",
        "stratified", "questionnaire", "interview", "observation", "experimental",
        "descriptive", "historical", "case study", "chi-square", "anova",
        "standard deviation", "mean", "median", "mode", "correlation", "regression",
        "spss", "null hypothesis", "type i", "type ii", "apa", "mla", "chicago"
    ],
    "p2_u10": [
        "academic library", "university library", "college library", "school library",
        "public library", "national library", "imperial library", "calcutta",
        "kolkata", "special library", "niscair", "niscpr", "insdoc", "desidoc",
        "nassdoc", "sendoc", "nisat", "nissat", "rrrlf", "raja rammohun roy",
        "library of congress", "british library", "unesco", "public library manifesto",
        "natis", "unisist", "pgi", "oclc", "worldcat", "knowledge management",
        "tacit knowledge", "explicit knowledge", "nonaka", "takeuchi",
        "digital preservation", "lockss", "clockss", "oais", "archiving",
        "mudaliar", "radhakrishnan", "ranganathan committee", "mehrotra"
    ],
}


def classify_question(
    paper_type: str,
    text: str,
    q_number: int = 0,
    passage_type: Optional[str] = None,
) -> Tuple[str, str]:
    """Return (topic_id, confidence_note) for a UGC NET question."""
    low = (text or "").lower()

    if paper_type == "PAPER_1":
        if passage_type == "DI_TABLE":
            return ("p1_u7", "passage_di")
        if passage_type == "RC_PASSAGE":
            return ("p1_u3", "passage_rc")

        scores = {}
        for tid, kws in PAPER1_KEYWORDS.items():
            s = 0
            for kw in kws:
                if kw in low:
                    s += 2 if len(kw) > 5 else 1
            scores[tid] = s

        # NTA Paper 1 positional prior (soft tie-breaker / boost)
        if 1 <= q_number <= 5 and ("table" in low or "graph" in low or "chart" in low or "%" in low or "ratio" in low):
            scores["p1_u7"] += 3
        elif 46 <= q_number <= 50 and ("passage" in low or "author" in low or "writer" in low):
            scores["p1_u3"] += 4

        best_tid = max(scores, key=scores.get)
        if scores[best_tid] == 0:
            # Positional fallback for standard 50-Q NTA Paper 1 ordering
            if 1 <= q_number <= 5:
                return ("p1_u7", "pos_fallback")
            if 6 <= q_number <= 10:
                return ("p1_u1", "pos_fallback")
            if 11 <= q_number <= 15:
                return ("p1_u2", "pos_fallback")
            if 16 <= q_number <= 20:
                return ("p1_u4", "pos_fallback")
            if 21 <= q_number <= 25:
                return ("p1_u5", "pos_fallback")
            if 26 <= q_number <= 30:
                return ("p1_u6", "pos_fallback")
            if 31 <= q_number <= 35:
                return ("p1_u8", "pos_fallback")
            if 36 <= q_number <= 40:
                return ("p1_u9", "pos_fallback")
            if 41 <= q_number <= 45:
                return ("p1_u10", "pos_fallback")
            if 46 <= q_number <= 50:
                return ("p1_u3", "pos_fallback")
            return ("p1_u1", "default")
        return (best_tid, "keyword")

    # PAPER_2 (Library & Information Science)
    scores = {}
    for tid, kws in PAPER2_KEYWORDS.items():
        s = 0
        for kw in kws:
            if kw in low:
                s += 2 if len(kw) > 5 else 1
        scores[tid] = s

    best_tid = max(scores, key=scores.get)
    if scores[best_tid] == 0:
        return ("p2_u1", "default")
    return (best_tid, "keyword")


def detect_question_pattern(stem: str, passage_type: Optional[str] = None) -> str:
    low = (stem or "").lower()
    if passage_type == "DI_TABLE":
        return "DATA_INTERPRETATION"
    if passage_type == "RC_PASSAGE":
        return "COMPREHENSION"
    if "assertion" in low and "reason" in low:
        return "ASSERTION_REASON"
    if "statement i" in low and "statement ii" in low:
        return "STATEMENT_I_II"
    if "match list" in low or "match the list" in low or ("list - i" in low or "list i" in low or "list–i" in low):
        return "MATCH_LIST"
    if re.search(r"(?i)\b(arrange|sequence|chronological|order)\b", low) and re.search(r"(?m)^\s*A\.", stem):
        return "SEQUENCE"
    if re.search(r"(?m)^\s*A\.", stem) and re.search(r"(?m)^\s*B\.", stem):
        return "MULTI_STATEMENT"
    return "MCQ"
