// הגדרות שליחת משוב ומאגרים חדשים (Google Forms)
const SITE_CONFIG = {
  // === חיבור ל-Google Forms ===
  googleFormArchiveUrl: "https://docs.google.com/forms/d/e/1FAIpQLScZ0IVt_MWUawZfiu9mMx3hKrIHRxEgH6WhH32edRyrW0fHng/viewform",
  googleFormFeedbackUrl: "https://docs.google.com/forms/d/e/1FAIpQLSe4Ty9-hvm68xV0iy0WOQooOn16jy90iQKL3lwnXl8RRL5-Sw/viewform",

  // מזהי השדות שחולצו מהטפסים הציבוריים לשליחה ישירה אוטומטית + מילוי מראש:
  googleFormArchiveEntries: {
    titleFull: "entry.324301653",
    url: "entry.1027089712",
    senderName: "entry.767149488",
    senderEmail: "entry.1517492860",
  },
  googleFormFeedbackEntries: {
    senderName: "entry.1198380906",
    senderEmail: "entry.2141634474",
    fullMessage: "entry.864803738",
  },

  // === ערוצים חלופיים ===
  contactEmail: "",
  githubRepo: "aba-tordoz/OTZAR-REB-YOEL",
  formEndpoint: "",
};
if (typeof window !== "undefined") window.SITE_CONFIG = SITE_CONFIG;                    // js/app.js
if (typeof module === "object" && module.exports) module.exports = SITE_CONFIG;          // api/feedback.js
