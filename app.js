/**
 * Simba 生活日記 — 靜態展示 + 月曆縮圖導覽（訪客無法新增紀錄）
 */
(function () {
  "use strict";

  var WEEKDAYS_ZH = ["日", "一", "二", "三", "四", "五", "六"];

  function pad2(n) {
    return n < 10 ? "0" + n : String(n);
  }

  function toDayKey(date) {
    return (
      date.getFullYear() +
      "-" +
      pad2(date.getMonth() + 1) +
      "-" +
      pad2(date.getDate())
    );
  }

  function parseDayKey(raw) {
    if (!raw) return null;
    var m = String(raw).match(/^(\d{4}-\d{2}-\d{2})/);
    return m ? m[1] : null;
  }

  function parseYearMonthFromKey(key) {
    var parts = key.split("-");
    return { y: Number(parts[0]), m: Number(parts[1]) - 1 };
  }

  function formatMonthLabel(y, m0) {
    return y + "年" + (m0 + 1) + "月";
  }

  function formatDateLabel(key, withWeekday) {
    if (!key) return "";
    var p = String(key).split("-");
    if (p.length < 3 || !p[2]) {
      return Number(p[0]) + "年" + Number(p[1]) + "月";
    }
    var label =
      Number(p[0]) +
      "年" +
      Number(p[1]) +
      "月" +
      Number(p[2]) +
      "日";
    if (withWeekday === false) return label;
    var d = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    return label + " · 週" + WEEKDAYS_ZH[d.getDay()];
  }

  function formatDayLabel(key) {
    return formatDateLabel(key, true);
  }

  /** Collect dated content from the page. */
  function discoverRecords() {
    var map = Object.create(null); // dayKey -> [{el, title, kind}]

    function add(el, dayKey, title, kind) {
      if (!dayKey || !el) return;
      if (!map[dayKey]) map[dayKey] = [];
      map[dayKey].push({ el: el, title: title || "紀錄", kind: kind || "entry" });
    }

    // Prefer cards / timeline items with time[datetime] or data-date
    var cards = document.querySelectorAll(
      ".outing-card, .timeline-card, [data-date], article:has(> .outing-body time), article:has(time[datetime])"
    );
    // :has may fail on older engines — also walk time elements
    cards = document.querySelectorAll(".outing-card, .timeline-card, [data-date]");

    cards.forEach(function (card) {
      var day =
        parseDayKey(card.getAttribute("data-date")) ||
        (function () {
          var t = card.querySelector("time[datetime]");
          return t ? parseDayKey(t.getAttribute("datetime")) : null;
        })();
      if (!day) return;
      if (!card.getAttribute("data-date")) card.setAttribute("data-date", day);
      var titleEl = card.querySelector("h3");
      var title = titleEl ? titleEl.textContent.trim() : "紀錄";
      var kind = card.getAttribute("data-kind") || (card.classList.contains("outing-card") ? "outing" : "journal");
      add(card, day, title, kind);
    });

    // Fallback: any remaining time[datetime] not already covered
    document.querySelectorAll("time[datetime]").forEach(function (t) {
      var day = parseDayKey(t.getAttribute("datetime"));
      if (!day) return;
      var host =
        t.closest(".outing-card, .timeline-card, article, figure") || t.parentElement;
      if (!host) return;
      var already =
        map[day] &&
        map[day].some(function (r) {
          return r.el === host || r.el.contains(t);
        });
      if (already) return;
      var titleEl = host.querySelector("h3");
      var title =
        (titleEl && titleEl.textContent.trim()) ||
        (host.querySelector("figcaption") &&
          host.querySelector("figcaption").textContent.trim()) ||
        "紀錄";
      add(host, day, title, "entry");
    });

    // Ensure a stable day anchor on the first item of each day
    Object.keys(map).forEach(function (day) {
      var first = map[day][0].el;
      var anchorId = "day-" + day;
      var existing = document.getElementById(anchorId);
      if (!existing && !first.id) {
        first.id = anchorId;
      }
    });

    return map;
  }

  function scrollToDay(dayKey) {
    var el = document.getElementById("day-" + dayKey);
    if (!el) {
      var records = discoverRecords();
      if (records[dayKey] && records[dayKey][0]) {
        el = records[dayKey][0].el;
      }
    }
    if (!el) return;
    if (history.replaceState) {
      history.replaceState(null, "", "#day-" + dayKey);
    } else {
      location.hash = "day-" + dayKey;
    }
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.classList.add("day-flash");
    window.setTimeout(function () {
      el.classList.remove("day-flash");
    }, 1600);
  }


  function initMediaMonth() {
    var root = document.querySelector("[data-media-month]");
    if (!root) return;

    var grid = root.querySelector("[data-mm-grid]");
    var label = root.querySelector("[data-mm-label]");
    var hint = root.querySelector("[data-mm-hint]");
    var prevBtn = root.querySelector("[data-mm-prev]");
    var nextBtn = root.querySelector("[data-mm-next]");
    var todayBtn = root.querySelector("[data-mm-today]");
    if (!grid || !label) return;

    var state = {
      byDate: Object.create(null), // dayKey -> media items[]
      records: discoverRecords(),
      viewY: null,
      viewM: null
    };

    function indexMedia(list) {
      state.byDate = Object.create(null);
      (list || []).forEach(function (it) {
        if (!it || !it.date) return;
        var key = parseDayKey(it.date);
        if (!key) return;
        if (!state.byDate[key]) state.byDate[key] = [];
        state.byDate[key].push(it);
      });
      Object.keys(state.byDate).forEach(function (k) {
        state.byDate[k].sort(function (a, b) {
          return String(a.id || "") < String(b.id || "") ? 1 : -1;
        });
      });
    }

    function pickDefaultMonth() {
      var keys = Object.keys(state.byDate).sort();
      if (!keys.length) {
        keys = Object.keys(state.records).sort();
      }
      if (keys.length) {
        var ym = parseYearMonthFromKey(keys[keys.length - 1]);
        state.viewY = ym.y;
        state.viewM = ym.m;
      } else {
        var now = new Date();
        state.viewY = now.getFullYear();
        state.viewM = now.getMonth();
      }
    }

    function thumbSrc(item) {
      if (!item) return "";
      return item.thumb || item.poster || item.src || "";
    }

    function pickCover(list) {
      if (!list || !list.length) return null;
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].monthCover) return list[i];
      }
      return list[0];
    }

    function openDay(dayKey) {
      var list = state.byDate[dayKey] || [];
      var cover = pickCover(list);
      if (cover && window.SimbaMedia && typeof window.SimbaMedia.open === "function") {
        window.SimbaMedia.open(cover);
        return;
      }
      scrollToDay(dayKey);
    }

    function render() {
      label.textContent = formatMonthLabel(state.viewY, state.viewM);
      grid.innerHTML = "";

      var first = new Date(state.viewY, state.viewM, 1);
      var startPad = first.getDay(); // 0=Sun — matches weekday row 日–六
      var daysInMonth = new Date(state.viewY, state.viewM + 1, 0).getDate();
      var todayKey = toDayKey(new Date());
      var monthPrefix = state.viewY + "-" + pad2(state.viewM + 1) + "-";
      var mediaDays = 0;

      for (var i = 0; i < startPad; i++) {
        var empty = document.createElement("div");
        empty.className = "media-month-cell is-pad";
        empty.setAttribute("aria-hidden", "true");
        grid.appendChild(empty);
      }

      for (var d = 1; d <= daysInMonth; d++) {
        var key = monthPrefix + pad2(d);
        var list = state.byDate[key] || [];
        var hasMedia = list.length > 0;
        var hasRecord = !!(state.records[key] && state.records[key].length);
        if (hasMedia) mediaDays += 1;

        var cell;
        if (hasMedia) {
          cell = document.createElement("button");
          cell.type = "button";
          cell.className = "media-month-cell has-media";
          cell.setAttribute("role", "gridcell");
          cell.dataset.date = key;
          cell.setAttribute(
            "aria-label",
            formatDayLabel(key) + "，" + list.length + " 張媒體"
          );

          var cover = pickCover(list);
          var img = document.createElement("img");
          img.className = "media-month-thumb";
          img.loading = "lazy";
          img.decoding = "async";
          img.alt = "";
          img.src = thumbSrc(cover);
          cell.appendChild(img);

          if (cover.type === "video") {
            var play = document.createElement("span");
            play.className = "media-month-play";
            play.setAttribute("aria-hidden", "true");
            play.innerHTML =
              '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
            cell.appendChild(play);
          }

          var dayNum = document.createElement("span");
          dayNum.className = "media-month-day-num on-thumb";
          dayNum.textContent = String(d);
          cell.appendChild(dayNum);

          if (list.length > 1) {
            var count = document.createElement("span");
            count.className = "media-month-count";
            count.textContent = String(list.length);
            cell.appendChild(count);
          }

          cell.addEventListener(
            "click",
            (function (dayKey) {
              return function () {
                openDay(dayKey);
              };
            })(key)
          );
        } else {
          cell = document.createElement("div");
          cell.className = "media-month-cell is-empty" + (hasRecord ? " has-record" : "");
          cell.setAttribute("role", "gridcell");
          cell.dataset.date = key;
          var num = document.createElement("span");
          num.className = "media-month-day-num";
          num.textContent = String(d);
          cell.appendChild(num);
          if (hasRecord) {
            cell.setAttribute("tabindex", "0");
            cell.setAttribute("aria-label", formatDayLabel(key) + "，有文字記錄");
            cell.addEventListener(
              "click",
              (function (dayKey) {
                return function () {
                  scrollToDay(dayKey);
                };
              })(key)
            );
            cell.addEventListener(
              "keydown",
              (function (dayKey) {
                return function (e) {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    scrollToDay(dayKey);
                  }
                };
              })(key)
            );
          } else {
            cell.setAttribute("aria-label", formatDayLabel(key));
          }
        }

        if (key === todayKey) {
          cell.classList.add("is-today");
          var badge = document.createElement("span");
          badge.className = "media-month-today-badge";
          badge.textContent = "今";
          cell.appendChild(badge);
        }

        grid.appendChild(cell);
      }

      if (hint) {
        hint.textContent = mediaDays
          ? "本月有 " + mediaDays + " 天有相片或影片"
          : "本月尚無媒體 · 有縮圖的日子可點開";
      }
    }

    function shiftMonth(delta) {
      state.viewM += delta;
      if (state.viewM < 0) {
        state.viewM = 11;
        state.viewY -= 1;
      } else if (state.viewM > 11) {
        state.viewM = 0;
        state.viewY += 1;
      }
      render();
    }

    if (prevBtn) prevBtn.addEventListener("click", function () { shiftMonth(-1); });
    if (nextBtn) nextBtn.addEventListener("click", function () { shiftMonth(1); });
    if (todayBtn) {
      todayBtn.addEventListener("click", function () {
        var now = new Date();
        state.viewY = now.getFullYear();
        state.viewM = now.getMonth();
        render();
      });
    }

    function ingest(list) {
      indexMedia(Array.isArray(list) ? list : []);
      if (state.viewY == null) pickDefaultMonth();
      // deep-link month from #day-YYYY-MM-DD
      var hash = location.hash.replace(/^#/, "");
      var hashDay = hash.match(/^day-(\d{4}-\d{2}-\d{2})$/);
      if (hashDay) {
        var h = parseYearMonthFromKey(hashDay[1]);
        state.viewY = h.y;
        state.viewM = h.m;
      }
      render();
    }

    function tryFromGlobal() {
      if (window.SimbaMedia && typeof window.SimbaMedia.getItems === "function") {
        var items = window.SimbaMedia.getItems();
        if (items && items.length) {
          ingest(items);
          return true;
        }
      }
      return false;
    }

    document.addEventListener("simba:media-ready", function () {
      tryFromGlobal();
    });

    if (!tryFromGlobal()) {
      fetch("media.json", { cache: "no-cache" })
        .then(function (res) {
          if (!res.ok) throw new Error("media.json " + res.status);
          return res.json();
        })
        .then(function (data) {
          ingest(data);
        })
        .catch(function (err) {
          console.warn(err);
          pickDefaultMonth();
          render();
          if (hint) hint.textContent = "無法載入相簿資料。";
        });
    }
  }


  /* —— Shared likes + comments (Firebase RTDB when configured) —— */
  var ENGAGEMENT_STORAGE_KEY = "simba-life-visitor-id";

  function engagementConfig() {
    return window.SIMBA_ENGAGEMENT || {};
  }

  function escapeHtmlAttr(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getVisitorId() {
    try {
      var id = localStorage.getItem(ENGAGEMENT_STORAGE_KEY);
      if (id && /^v_[a-z0-9]+$/i.test(id)) return id;
      id =
        "v_" +
        Math.random().toString(36).slice(2, 10) +
        Date.now().toString(36).slice(-4);
      localStorage.setItem(ENGAGEMENT_STORAGE_KEY, id);
      return id;
    } catch (e) {
      return "v_anon";
    }
  }

  function ensurePostId(card, index) {
    var id = card.id || card.getAttribute("data-post-id");
    if (id) {
      card.setAttribute("data-post-id", id);
      return id;
    }
    var date = card.getAttribute("data-date") || "unknown";
    var kind = card.getAttribute("data-kind") || "post";
    id = kind + "-" + date + "-" + index;
    card.id = id;
    card.setAttribute("data-post-id", id);
    return id;
  }

  function buildEngagementShell(postId) {
    var wrap = document.createElement("div");
    wrap.className = "engagement";
    wrap.setAttribute("data-engagement-for", postId);
    wrap.innerHTML =
      '<div class="engagement-bar">' +
      '<button type="button" class="like-btn" aria-pressed="false" aria-label="讚好">' +
      '<span class="like-heart" aria-hidden="true">♡</span>' +
      '<span class="like-count">0</span>' +
      "</button>" +
      '<span class="engagement-meta">留言</span>' +
      "</div>" +
      '<ul class="comment-list" aria-label="留言列表"></ul>' +
      '<form class="comment-form">' +
      '<input type="text" class="comment-input" maxlength="200" placeholder="寫留言…" autocomplete="off" enterkeyhint="send" />' +
      '<button type="submit" class="comment-send">送出</button>' +
      "</form>" +
      '<p class="engagement-status" hidden></p>';
    return wrap;
  }

  function formatCommentTime(ts) {
    if (!ts) return "";
    try {
      var d = new Date(ts);
      if (isNaN(d.getTime())) return "";
      return d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate();
    } catch (e) {
      return "";
    }
  }

  function mountEngagement(card, shell) {
    var outingBody = card.querySelector(".outing-body");
    if (outingBody) {
      outingBody.appendChild(shell);
      return;
    }
    var media = card.querySelector(".entry-media");
    if (media) {
      media.insertAdjacentElement("afterend", shell);
      return;
    }
    card.appendChild(shell);
  }

  function initEngagement() {
    var cards = document.querySelectorAll(".timeline-card, .outing-card");
    if (!cards.length) return;

    var cfg = engagementConfig();
    var maxLen = cfg.maxCommentLength || 200;
    var rootPath = cfg.rootPath || "simba-life/posts";
    var visitorId = getVisitorId();
    var db = null;
    var live = false;

    if (
      cfg.enabled &&
      cfg.firebase &&
      cfg.firebase.apiKey &&
      cfg.firebase.databaseURL &&
      window.firebase
    ) {
      try {
        if (!firebase.apps.length) {
          firebase.initializeApp(cfg.firebase);
        }
        db = firebase.database();
        live = true;
      } catch (err) {
        console.warn("Simba engagement: Firebase init failed", err);
        live = false;
      }
    }

    cards.forEach(function (card, index) {
      var postId = ensurePostId(card, index);
      if (card.querySelector("[data-engagement-for]")) return;

      var shell = buildEngagementShell(postId);
      mountEngagement(card, shell);

      var likeBtn = shell.querySelector(".like-btn");
      var likeCountEl = shell.querySelector(".like-count");
      var heartEl = shell.querySelector(".like-heart");
      var listEl = shell.querySelector(".comment-list");
      var form = shell.querySelector(".comment-form");
      var input = shell.querySelector(".comment-input");
      var sendBtn = shell.querySelector(".comment-send");
      var statusEl = shell.querySelector(".engagement-status");
      var liked = false;
      var likeCount = 0;

      function setStatus(msg, isError) {
        if (!statusEl) return;
        if (!msg) {
          statusEl.hidden = true;
          statusEl.textContent = "";
          statusEl.classList.remove("is-error");
          return;
        }
        statusEl.hidden = false;
        statusEl.textContent = msg;
        statusEl.classList.toggle("is-error", !!isError);
      }

      function renderLike() {
        likeCountEl.textContent = String(likeCount);
        likeBtn.setAttribute("aria-pressed", liked ? "true" : "false");
        likeBtn.classList.toggle("is-liked", liked);
        heartEl.textContent = liked ? "♥" : "♡";
      }

      function renderComments(comments) {
        listEl.innerHTML = "";
        if (!comments || !comments.length) return;
        comments.forEach(function (c) {
          var li = document.createElement("li");
          li.className = "comment-item";
          li.innerHTML =
            '<span class="comment-text">' +
            escapeHtmlAttr(c.text) +
            "</span>" +
            (c.createdAt
              ? '<time class="comment-time">' +
                escapeHtmlAttr(formatCommentTime(c.createdAt)) +
                "</time>"
              : "");
          listEl.appendChild(li);
        });
      }

      if (!live) {
        likeBtn.disabled = true;
        input.disabled = true;
        input.placeholder = "留言即將開放";
        sendBtn.disabled = true;
        renderLike();
        return;
      }

      var postRef = db.ref(rootPath + "/" + postId);
      var likesRef = postRef.child("likes");
      var likeCountRef = postRef.child("likeCount");
      var commentsRef = postRef.child("comments");

      likeCountRef.on("value", function (snap) {
        var v = snap.val();
        likeCount = typeof v === "number" ? v : 0;
        renderLike();
      });

      likesRef.child(visitorId).on("value", function (snap) {
        liked = snap.val() === true;
        renderLike();
      });

      commentsRef.limitToLast(50).on("value", function (snap) {
        var raw = snap.val() || {};
        var arr = Object.keys(raw).map(function (k) {
          return {
            id: k,
            text: (raw[k] && raw[k].text) || "",
            createdAt: (raw[k] && raw[k].createdAt) || 0
          };
        });
        arr.sort(function (a, b) {
          return a.createdAt - b.createdAt;
        });
        renderComments(arr);
      });

      likeBtn.addEventListener("click", function () {
        likeBtn.disabled = true;
        var myLike = likesRef.child(visitorId);
        myLike
          .once("value")
          .then(function (snap) {
            var currently = snap.val() === true;
            if (currently) {
              return myLike.remove().then(function () {
                return likeCountRef.transaction(function (cur) {
                  cur = typeof cur === "number" ? cur : 0;
                  return cur > 0 ? cur - 1 : 0;
                });
              });
            }
            return myLike.set(true).then(function () {
              return likeCountRef.transaction(function (cur) {
                cur = typeof cur === "number" ? cur : 0;
                return cur + 1;
              });
            });
          })
          .catch(function (err) {
            console.warn(err);
            setStatus("暫時無法讚好，請稍後再試", true);
          })
          .then(function () {
            likeBtn.disabled = false;
          });
      });

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var text = (input.value || "").trim();
        if (!text) return;
        if (text.length > maxLen) {
          setStatus("留言請在 " + maxLen + " 字以內", true);
          return;
        }
        sendBtn.disabled = true;
        commentsRef
          .push({
            text: text.slice(0, maxLen),
            createdAt: Date.now()
          })
          .then(function () {
            input.value = "";
            setStatus("");
          })
          .catch(function (err) {
            console.warn(err);
            setStatus("留言送出失敗，請稍後再試", true);
          })
          .then(function () {
            sendBtn.disabled = false;
          });
      });
    });
  }


  /* —— 相簿／影片牆 —— */
  var GALLERY_PAGE_SIZE = 12;
  var GALLERY_TAG_ORDER = ["小時候", "日記", "絕育", "日常", "午睡", "外出", "散步", "家人", "餐廳", "日落"];

  function formatGalleryDate(key) {
    var p = String(key).split("-");
    if (p.length < 3) return key;
    return Number(p[0]) + "年" + Number(p[1]) + "月" + Number(p[2]) + "日";
  }

  function monthKeyFromDate(dateStr) {
    return String(dateStr).slice(0, 7);
  }

  function formatMonthChip(ym) {
    var p = ym.split("-");
    return p[0] + "-" + p[1];
  }

  function playIconSvg() {
    return (
      '<svg viewBox="0 0 12 12" aria-hidden="true"><path fill="currentColor" d="M3 1.5v9l8-4.5z"/></svg>'
    );
  }

  function initGallery() {
    var section = document.getElementById("gallery");
    if (!section) return;

    var grid = section.querySelector("[data-gallery-grid]");
    var emptyEl = section.querySelector("[data-gallery-empty]");
    var moreWrap = section.querySelector("[data-gallery-more-wrap]");
    var moreBtn = section.querySelector("[data-gallery-more]");
    var datesRow = section.querySelector("[data-gallery-dates]");
    var tagsRow = section.querySelector("[data-gallery-tags]");
    var lightbox = document.querySelector("[data-lightbox]");
    if (!grid || !datesRow || !tagsRow || !lightbox) return;

    var state = {
      items: [],
      dateFilter: "all",
      tagFilter: null,
      shown: GALLERY_PAGE_SIZE
    };

    var lbMedia = lightbox.querySelector("[data-lightbox-media]");
    var lbDate = lightbox.querySelector("[data-lightbox-date]");
    var lbTags = lightbox.querySelector("[data-lightbox-tags]");
    var lbEntry = lightbox.querySelector("[data-lightbox-entry]");

    function todayParts() {
      var n = new Date();
      return { y: n.getFullYear(), m: n.getMonth() + 1, key: toDayKey(n) };
    }

    function matchesFilters(item) {
      var d = item.date;
      var df = state.dateFilter;
      if (df && df !== "all") {
        if (df === "month") {
          var t = todayParts();
          if (monthKeyFromDate(d) !== t.y + "-" + pad2(t.m)) return false;
        } else if (df === "year") {
          if (String(d).slice(0, 4) !== String(todayParts().y)) return false;
        } else if (df.indexOf("-") === 4 && df.length === 7) {
          if (monthKeyFromDate(d) !== df) return false;
        } else if (/^\d{4}-\d{2}-\d{2}$/.test(df)) {
          if (d !== df) return false;
        }
      }
      if (state.tagFilter) {
        var tags = item.tags || [];
        if (tags.indexOf(state.tagFilter) < 0) return false;
      }
      return true;
    }

    function filtered() {
      return state.items.filter(matchesFilters);
    }

    function makeChip(label, value, group) {
      var btn = document.createElement("button");
      btn.type = "button";
      btn.className = "gallery-chip";
      btn.textContent = label;
      btn.setAttribute("data-filter-group", group);
      btn.setAttribute("data-filter-value", value);
      return btn;
    }

    function buildFilterChips() {
      datesRow.innerHTML = "";
      tagsRow.innerHTML = "";

      datesRow.appendChild(makeChip("全部", "all", "date"));
      datesRow.appendChild(makeChip("本月", "month", "date"));
      datesRow.appendChild(makeChip("今年", "year", "date"));

      var months = {};
      state.items.forEach(function (it) {
        months[monthKeyFromDate(it.date)] = true;
      });
      Object.keys(months)
        .sort()
        .reverse()
        .forEach(function (ym) {
          datesRow.appendChild(makeChip(formatMonthChip(ym), ym, "date"));
        });

      tagsRow.appendChild(makeChip("全部標籤", "", "tag"));
      var present = {};
      state.items.forEach(function (it) {
        (it.tags || []).forEach(function (t) {
          present[t] = true;
        });
      });
      GALLERY_TAG_ORDER.forEach(function (t) {
        if (present[t]) tagsRow.appendChild(makeChip(t, t, "tag"));
      });

      syncChipActive();
    }

    function syncChipActive() {
      datesRow.querySelectorAll(".gallery-chip").forEach(function (btn) {
        var v = btn.getAttribute("data-filter-value");
        btn.classList.toggle("is-active", v === state.dateFilter);
      });
      tagsRow.querySelectorAll(".gallery-chip").forEach(function (btn) {
        var v = btn.getAttribute("data-filter-value") || "";
        var active = state.tagFilter ? v === state.tagFilter : v === "";
        btn.classList.toggle("is-active", active);
      });
    }

    function openLightbox(item) {
      lbMedia.innerHTML = "";
      if (item.type === "video") {
        var video = document.createElement("video");
        video.controls = true;
        video.playsInline = true;
        video.preload = "metadata";
        if (item.thumb) video.poster = item.thumb;
        var source = document.createElement("source");
        source.src = item.src;
        source.type = "video/mp4";
        video.appendChild(source);
        lbMedia.appendChild(video);
        try {
          video.play();
        } catch (e) {}
      } else {
        var img = document.createElement("img");
        img.src = item.src;
        img.alt = item.alt || "";
        lbMedia.appendChild(img);
      }
      lbDate.textContent = formatGalleryDate(item.date);
      lbTags.textContent = (item.tags || []).join(" · ");
      if (item.entryId && document.getElementById(item.entryId)) {
        lbEntry.hidden = false;
        lbEntry.href = "#" + item.entryId;
        lbEntry.onclick = function (e) {
          e.preventDefault();
          closeLightbox();
          jumpToEntry(item.entryId);
        };
      } else {
        lbEntry.hidden = true;
        lbEntry.onclick = null;
      }
      lightbox.hidden = false;
      document.body.style.overflow = "hidden";
    }

    function closeLightbox() {
      var v = lbMedia.querySelector("video");
      if (v) {
        try {
          v.pause();
        } catch (e) {}
      }
      lbMedia.innerHTML = "";
      lightbox.hidden = true;
      document.body.style.overflow = "";
    }

    function jumpToEntry(entryId) {
      var el = document.getElementById(entryId);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("entry-flash");
      void el.offsetWidth;
      el.classList.add("entry-flash");
      window.setTimeout(function () {
        el.classList.remove("entry-flash");
      }, 1500);
    }

    function renderGrid() {
      var list = filtered();
      grid.innerHTML = "";
      if (!list.length) {
        emptyEl.hidden = false;
        moreWrap.hidden = true;
        return;
      }
      emptyEl.hidden = true;
      var slice = list.slice(0, state.shown);
      slice.forEach(function (item) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "gallery-item";
        btn.setAttribute("data-media-id", item.id);
        btn.setAttribute(
          "aria-label",
          (item.type === "video" ? "影片：" : "相片：") + (item.alt || item.id)
        );
        var img = document.createElement("img");
        img.className = "gallery-thumb";
        img.loading = "lazy";
        img.decoding = "async";
        img.alt = "";
        img.src = item.type === "video" ? item.thumb || item.src : item.src;
        btn.appendChild(img);
        if (item.type === "video") {
          var badge = document.createElement("span");
          badge.className = "gallery-play";
          badge.innerHTML = playIconSvg();
          btn.appendChild(badge);
        }
        btn.addEventListener("click", function () {
          openLightbox(item);
        });
        grid.appendChild(btn);
      });
      moreWrap.hidden = list.length <= state.shown;
    }

    function onFilterClick(e) {
      var btn = e.target.closest(".gallery-chip");
      if (!btn) return;
      var group = btn.getAttribute("data-filter-group");
      var value = btn.getAttribute("data-filter-value") || "";
      if (group === "date") {
        state.dateFilter = value || "all";
      } else if (group === "tag") {
        state.tagFilter = value || null;
      }
      state.shown = GALLERY_PAGE_SIZE;
      syncChipActive();
      renderGrid();
    }

    datesRow.addEventListener("click", onFilterClick);
    tagsRow.addEventListener("click", onFilterClick);
    moreBtn.addEventListener("click", function () {
      state.shown += GALLERY_PAGE_SIZE;
      renderGrid();
    });
    lightbox.querySelectorAll("[data-lightbox-close]").forEach(function (el) {
      el.addEventListener("click", closeLightbox);
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && !lightbox.hidden) closeLightbox();
    });

    // Bidirectional: diary / outing thumbs open lightbox or jump with day filter
    function findBySrc(src) {
      if (!src) return null;
      var clean = src.split("#")[0].split("?")[0];
      var path = clean.replace(/^\.\//, "");
      for (var i = 0; i < state.items.length; i++) {
        var it = state.items[i];
        if (it.src === path || (it.thumb && it.thumb === path)) return it;
        if (path.endsWith(it.src) || (it.thumb && path.endsWith(it.thumb))) return it;
      }
      return null;
    }

    document.addEventListener("click", function (e) {
      var media = e.target.closest(
        ".journal-photo, .outing-img, .outing-video, .childhood-video, .timeline-card video, .outing-card video"
      );
      if (!media) return;
      if (media.closest("[data-gallery-grid], [data-lightbox]")) return;
      var src =
        media.currentSrc ||
        media.getAttribute("src") ||
        (media.querySelector &&
          media.querySelector("source") &&
          media.querySelector("source").getAttribute("src"));
      var item = findBySrc(src);
      if (!item && media.tagName === "VIDEO") {
        var poster = media.getAttribute("poster");
        item = findBySrc(poster);
      }
      if (!item) return;
      e.preventDefault();
      openLightbox(item);
    });

    // Deep link: #gallery?date=YYYY-MM-DD or hash day filter via query on hash
    function applyHashFilter() {
      var hash = location.hash || "";
      var m = hash.match(/^#gallery(?:\?(.*))?$/);
      if (!m) return;
      var params = new URLSearchParams(m[1] || "");
      var day = params.get("date");
      var tag = params.get("tag");
      if (day) state.dateFilter = day;
      if (tag) state.tagFilter = tag;
      syncChipActive();
      renderGrid();
    }

    window.addEventListener("hashchange", applyHashFilter);

    window.SimbaMedia = {
      open: openLightbox,
      close: closeLightbox,
      getItems: function () {
        return state.items;
      }
    };

    fetch("media.json", { cache: "no-cache" })
      .then(function (res) {
        if (!res.ok) throw new Error("media.json " + res.status);
        return res.json();
      })
      .then(function (data) {
        state.items = Array.isArray(data) ? data.slice() : [];
        state.items.sort(function (a, b) {
          if (a.date === b.date) return (a.id < b.id ? 1 : -1);
          return a.date < b.date ? 1 : -1;
        });
        buildFilterChips();
        applyHashFilter();
        renderGrid();
        try {
          document.dispatchEvent(new CustomEvent("simba:media-ready"));
        } catch (e) {}
      })
      .catch(function (err) {
        console.warn(err);
        emptyEl.hidden = false;
        emptyEl.textContent = "這段日子還沒有照片";
        moreWrap.hidden = true;
      });
  }



  function mergeVaxShot(vax, visit, rec) {
    var types = (vax && vax.vaccineTypes) || {};
    var base = rec && rec.name && types[rec.name] ? types[rec.name] : {};
    var out = {};
    [base, rec].forEach(function (src) {
      Object.keys(src).forEach(function (k) {
        if (src[k] != null) out[k] = src[k];
      });
    });
    if (visit) {
      if (!out.date && visit.date) out.date = visit.date;
      if (!out.clinicWeight && visit.clinicWeight) out.clinicWeight = visit.clinicWeight;
      if (!out.vet && visit.vet) out.vet = visit.vet;
    }
    return out;
  }

  function isUpcomingBooster(boosterDate) {
    if (!boosterDate) return false;
    var now = new Date();
    var ym =
      now.getFullYear() +
      "-" +
      String(now.getMonth() + 1).padStart(2, "0");
    var today =
      ym + "-" + String(now.getDate()).padStart(2, "0");
    if (/^\d{4}-\d{2}$/.test(boosterDate)) return boosterDate > ym;
    if (/^\d{4}-\d{2}-\d{2}$/.test(boosterDate)) return boosterDate > today;
    return false;
  }

  function collectVaxVisits(vax) {
    if (vax && Array.isArray(vax.visits) && vax.visits.length) {
      return vax.visits.slice();
    }
    if (vax && Array.isArray(vax.records) && vax.records.length) {
      return [{ shots: vax.records }];
    }
    return [];
  }

  function appendVaxPurpose(mount, rec) {
    if (!rec) return;
    if (rec.what) {
      var what = document.createElement("p");
      what.className = "vax-what";
      what.textContent = rec.what;
      mount.appendChild(what);
    }

    var covers = Array.isArray(rec.covers) ? rec.covers : [];
    if (rec.purpose || rec.purposeIntro || covers.length) {
      var coversLabel = document.createElement("p");
      coversLabel.className = "vax-covers-label";
      coversLabel.textContent = rec.purposeLabel || "有乜用";
      mount.appendChild(coversLabel);
      if (rec.purpose) {
        var purpose = document.createElement("p");
        purpose.className = "vax-purpose";
        purpose.textContent = rec.purpose;
        mount.appendChild(purpose);
      }
      if (rec.purposeIntro) {
        var intro = document.createElement("p");
        intro.className = "vax-purpose-intro";
        intro.textContent = rec.purposeIntro;
        mount.appendChild(intro);
      }
      if (covers.length && !rec.purpose) {
        var coversUl = document.createElement("ul");
        coversUl.className = "vax-covers";
        covers.forEach(function (c) {
          var item = document.createElement("li");
          var text;
          var note;
          if (typeof c === "string") {
            text = c;
          } else if (c && c.name) {
            text = c.en ? c.name + "（" + c.en + "）" : c.name;
            note = c.note;
          } else {
            return;
          }
          if (note) {
            var strong = document.createElement("strong");
            strong.className = "vax-cover-name";
            strong.textContent = text;
            item.appendChild(strong);
            item.appendChild(document.createTextNode("：" + note));
          } else {
            item.textContent = text;
          }
          coversUl.appendChild(item);
        });
        mount.appendChild(coversUl);
      }
    }

    if (rec.interval) {
      var intervalLabel = document.createElement("p");
      intervalLabel.className = "vax-covers-label";
      intervalLabel.textContent = rec.intervalLabel || "幾耐打一劑";
      mount.appendChild(intervalLabel);
      var interval = document.createElement("p");
      interval.className = "vax-interval";
      interval.textContent = rec.interval;
      mount.appendChild(interval);
    }
  }

  function vaccineTypeNames(types) {
    var names = Object.keys(types || {});
    var preferred = ["Nobivac DHPPi", "Nobivac L4"];
    var out = [];
    preferred.forEach(function (n) {
      if (types[n]) out.push(n);
    });
    names.forEach(function (n) {
      if (out.indexOf(n) < 0) out.push(n);
    });
    return out;
  }

  function renderVaxLegend(vax) {
    var mount = document.getElementById("vax-legend");
    if (!mount) return;
    var types = (vax && vax.vaccineTypes) || {};
    var names = vaccineTypeNames(types);
    if (!names.length) return;
    mount.innerHTML = "";
    names.forEach(function (name) {
      var rec = types[name];
      if (!rec) return;
      var card = document.createElement("article");
      card.className = "vax-legend-card";
      var h4 = document.createElement("h4");
      h4.textContent = name;
      card.appendChild(h4);
      appendVaxPurpose(card, rec);
      mount.appendChild(card);
    });
  }

  function appendTimeCell(tr, tag, dateStr, attrs) {
    var cell = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] != null) cell.setAttribute(k, attrs[k]);
      });
    }
    if (dateStr) {
      var t = document.createElement("time");
      t.setAttribute("datetime", dateStr);
      t.textContent = formatDateLabel(dateStr, false);
      cell.appendChild(t);
    }
    tr.appendChild(cell);
    return cell;
  }

  function appendTextCell(tr, tag, text, attrs) {
    var cell = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (attrs[k] != null) cell.setAttribute(k, attrs[k]);
      });
    }
    if (text) cell.textContent = text;
    tr.appendChild(cell);
    return cell;
  }

  function renderVaxTable(vax, visits, mount) {
    mount.innerHTML = "";
    var table = document.createElement("table");
    table.className = "vax-table";
    var caption = document.createElement("caption");
    caption.className = "vax-table-caption";
    caption.textContent = "打針記錄";
    table.appendChild(caption);

    var thead = document.createElement("thead");
    var hr = document.createElement("tr");
    ["日期", "疫苗", "批次 / Lot", "有效期", "診所體重", "獸醫", "下次加強針"].forEach(function (label) {
      var th = document.createElement("th");
      th.setAttribute("scope", "col");
      th.textContent = label;
      hr.appendChild(th);
    });
    thead.appendChild(hr);
    table.appendChild(thead);

    var tbody = document.createElement("tbody");
    visits.forEach(function (visit, visitIndex) {
      if (!visit) return;
      var shots = (Array.isArray(visit.shots) ? visit.shots : [])
        .map(function (rec) { return mergeVaxShot(vax, visit, rec); })
        .filter(function (rec) { return rec && rec.name; });
      var n = shots.length;
      if (!n) return;
      var sameBooster = n > 1 && shots.every(function (s) {
        return s.boosterDate && s.boosterDate === shots[0].boosterDate;
      });
      var alt = visitIndex % 2 === 1;
      shots.forEach(function (rec, i) {
        var tr = document.createElement("tr");
        var cls = [];
        if (i === 0) cls.push("vax-visit-start");
        if (alt) cls.push("vax-visit-alt");
        if (cls.length) tr.className = cls.join(" ");

        if (i === 0 && visit.date) {
          appendTimeCell(tr, "th", visit.date, { scope: "row", rowspan: String(n) });
        } else if (i === 0) {
          appendTextCell(tr, "th", "", { scope: "row", rowspan: String(n) });
        }

        appendTextCell(tr, "td", rec.name);

        var batchTd = document.createElement("td");
        batchTd.className = "vax-col-batch";
        if (rec.batch) {
          if (rec.batchLabel) {
            var kind = document.createElement("span");
            kind.className = "vax-batch-kind";
            kind.textContent = rec.batchLabel;
            batchTd.appendChild(kind);
          }
          batchTd.appendChild(document.createTextNode((rec.batchLabel ? " " : "") + rec.batch));
        }
        tr.appendChild(batchTd);

        appendTextCell(tr, "td", rec.expiry || rec.expiryNote || "");

        if (i === 0) {
          appendTextCell(tr, "td", visit.clinicWeight || rec.clinicWeight || "", { rowspan: String(n) });
          appendTextCell(tr, "td", visit.vet || rec.vet || vax.vet || "", { rowspan: String(n) });
        }

        if (i === 0 || !sameBooster) {
          var boosterAttrs = {};
          if (sameBooster) boosterAttrs.rowspan = String(n);
          appendTimeCell(tr, "td", rec.boosterDate || "", boosterAttrs);
        }

        tbody.appendChild(tr);
      });
    });
    table.appendChild(tbody);
    mount.appendChild(table);
  }

  function renderVaccinations(data) {
    var vax = data && data.vaccinations ? data.vaccinations : null;
    if (!vax) return;

    var photoWrap = document.getElementById("vax-card-photos");
    var cards = Array.isArray(vax.cards) && vax.cards.length
      ? vax.cards
      : vax.cardImage
        ? [{ src: vax.cardImage, alt: vax.cardAlt || "" }]
        : [];
    if (photoWrap && cards.length) {
      photoWrap.innerHTML = "";
      cards.forEach(function (card) {
        if (!card || !card.src) return;
        var fig = document.createElement("figure");
        fig.className = "vax-card-photo";
        if (card.caption) {
          var cap = document.createElement("figcaption");
          cap.textContent = card.caption;
          fig.appendChild(cap);
        }
        var img = document.createElement("img");
        img.setAttribute("src", card.src);
        img.setAttribute("alt", card.alt || "");
        if (card.width) img.setAttribute("width", card.width);
        if (card.height) img.setAttribute("height", card.height);
        img.setAttribute("loading", "lazy");
        fig.appendChild(img);
        photoWrap.appendChild(fig);
      });
    }

    renderVaxLegend(vax);

    var recordList = document.getElementById("vax-record-list");
    var visits = collectVaxVisits(vax);
    visits.sort(function (a, b) {
      var da = a && a.date ? a.date : "";
      var db = b && b.date ? b.date : "";
      if (da === db) return 0;
      return da < db ? 1 : -1;
    });
    if (recordList && visits.length) {
      renderVaxTable(vax, visits, recordList);
    }

    var boosterList = document.getElementById("vax-booster-list");
    if (boosterList) {
      var boosters = [];
      visits.forEach(function (visit) {
        var shots = visit && Array.isArray(visit.shots) ? visit.shots : [];
        shots.forEach(function (rec) {
          rec = mergeVaxShot(vax, visit, rec);
          if (rec && rec.name && rec.boosterDate && isUpcomingBooster(rec.boosterDate)) {
            boosters.push(rec);
          }
        });
      });
      boosters.sort(function (a, b) {
        if (a.boosterDate === b.boosterDate) return 0;
        return a.boosterDate < b.boosterDate ? -1 : 1;
      });
      boosterList.innerHTML = "";
      boosters.forEach(function (rec) {
        var li = document.createElement("li");
        var main = document.createElement("div");
        main.className = "vax-booster-main";
        var time = document.createElement("time");
        time.setAttribute("datetime", rec.boosterDate);
        time.textContent = formatDayLabel(rec.boosterDate);
        var span = document.createElement("span");
        span.className = "vax-booster-name";
        span.textContent = rec.name;
        main.appendChild(time);
        main.appendChild(span);
        li.appendChild(main);
        if (rec.intervalShort) {
          var note = document.createElement("p");
          note.className = "vax-booster-interval";
          note.textContent = "根據呢張針卡，" + rec.intervalShort;
          li.appendChild(note);
        }
        boosterList.appendChild(li);
      });
    }
  }


  var INFO_VIEWS = { profile: true, vaccination: true };

  function viewFromHash() {
    var h = (location.hash || "").replace(/^#/, "").split("?")[0];
    return INFO_VIEWS[h] ? h : "home";
  }

  function applyInfoView() {
    var view = viewFromHash();
    var root = document.documentElement;
    if (root.getAttribute("data-view") !== view) {
      root.setAttribute("data-view", view);
    }

    var links = document.querySelectorAll(".nav a");
    Array.prototype.forEach.call(links, function (a) {
      var href = (a.getAttribute("href") || "").replace(/^#/, "");
      if (view !== "home" && href === view) {
        a.setAttribute("aria-current", "page");
      } else {
        a.removeAttribute("aria-current");
      }
    });

    var home = document.getElementById("home");
    var profile = document.getElementById("profile");
    var vax = document.getElementById("vaccination");
    if (home) home.setAttribute("aria-hidden", view === "home" ? "false" : "true");
    if (profile) profile.setAttribute("aria-hidden", view === "profile" ? "false" : "true");
    if (vax) vax.setAttribute("aria-hidden", view === "vaccination" ? "false" : "true");

    if (view !== "home") {
      window.scrollTo(0, 0);
      var page = document.getElementById(view);
      if (page) {
        var heading = page.querySelector("h2");
        if (heading) {
          if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
          try {
            heading.focus({ preventScroll: true });
          } catch (err) {}
        }
      }
      return;
    }

    var targetId = (location.hash || "").replace(/^#/, "").split("?")[0];
    if (!targetId || targetId === "top") {
      window.scrollTo(0, 0);
    } else {
      window.requestAnimationFrame(function () {
        var el = document.getElementById(targetId);
        if (el) el.scrollIntoView();
      });
    }
  }

  function initInfoPages() {
    applyInfoView();
    window.addEventListener("hashchange", applyInfoView);
  }

  function initProfile() {
    var list = document.getElementById("profile-weight-list");
    var factsEl = document.querySelector(".profile-facts");
    var vaxPanel = document.getElementById("vaccination-panel");
    if (!list && !factsEl && !vaxPanel) return;

    fetch("profile.json", { cache: "no-cache" })
      .then(function (res) {
        if (!res.ok) throw new Error("profile.json " + res.status);
        return res.json();
      })
      .then(function (data) {
        var weights = data && Array.isArray(data.weights) ? data.weights.slice() : [];
        weights.sort(function (a, b) {
          if (a.date === b.date) return 0;
          return a.date < b.date ? 1 : -1;
        });
        if (list && weights.length) {
          list.innerHTML = "";
          weights.forEach(function (row) {
            if (!row || !row.date || !row.weight) return;
            var li = document.createElement("li");
            var time = document.createElement("time");
            time.setAttribute("datetime", row.date);
            time.textContent = formatDayLabel(row.date);
            var w = document.createElement("span");
            w.className = "profile-weight";
            w.textContent = row.weight;
            li.appendChild(time);
            li.appendChild(w);
            list.appendChild(li);
          });
        }

        var facts = data && Array.isArray(data.facts) ? data.facts : [];
        if (factsEl && facts.length) {
          factsEl.innerHTML = "";
          facts.forEach(function (fact) {
            if (!fact || !fact.label || !fact.value) return;
            var row = document.createElement("div");
            var dt = document.createElement("dt");
            dt.textContent = fact.label;
            var dd = document.createElement("dd");
            dd.textContent = fact.value;
            row.appendChild(dt);
            row.appendChild(dd);
            factsEl.appendChild(row);
          });
        }

        renderVaccinations(data);
      })
      .catch(function (err) {
        console.warn(err);
      });
  }

  function boot() {
    initInfoPages();
    initProfile();
    initMediaMonth();
    initGallery();
    function startEngagement() {
      initEngagement();
    }
    // firebase-*-compat.js are defer; wait until available or give up briefly
    if (window.firebase || !engagementConfig().enabled) {
      startEngagement();
      return;
    }
    var tries = 0;
    var timer = window.setInterval(function () {
      tries += 1;
      if (window.firebase || tries > 40) {
        window.clearInterval(timer);
        startEngagement();
      }
    }, 50);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
