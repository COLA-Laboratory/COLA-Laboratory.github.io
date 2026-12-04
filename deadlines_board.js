(function () {
  const board = document.getElementById("deadline-board");
  const dataElement = document.getElementById("deadline-board-data");

  if (!board || !dataElement) {
    return;
  }

  const payload = JSON.parse(dataElement.textContent);
  const subjects = payload.subjects || [];
  const conferences = payload.conferences || [];
  const subjectMap = new Map(subjects.map((subject) => [subject.code, subject]));
  const allSubjectCodes = subjects.map((subject) => subject.code);
  const defaultSubjectCodes = ["AI", "ML", "CV"].filter(function (code) {
    return subjectMap.has(code);
  });

  const filtersElement = document.getElementById("deadline-filters");
  const resetElement = document.getElementById("deadline-reset");
  const summaryElement = document.getElementById("deadline-summary");
  const selectionElement = document.getElementById("deadline-selection");
  const messageElement = document.getElementById("deadline-message");
  const upcomingSection = document.getElementById("deadline-upcoming-section");
  const upcomingCount = document.getElementById("deadline-upcoming-count");
  const upcomingGrid = document.getElementById("deadline-upcoming");
  const ongoingSection = document.getElementById("deadline-ongoing-section");
  const ongoingCount = document.getElementById("deadline-ongoing-count");
  const ongoingGrid = document.getElementById("deadline-ongoing");
  const pastSection = document.getElementById("deadline-past-section");
  const pastCount = document.getElementById("deadline-past-count");
  const pastGrid = document.getElementById("deadline-past");
  const pastToggle = document.getElementById("deadline-past-toggle");

  const dateFormatter = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric"
  });
  const monthMap = {
    jan: 0,
    feb: 1,
    mar: 2,
    apr: 3,
    may: 4,
    jun: 5,
    jul: 6,
    aug: 7,
    sep: 8,
    oct: 9,
    nov: 10,
    dec: 11
  };

  let selectedSubjects = getInitialSubjectSelection();
  let archiveExpanded = false;

  const normalizedConferences = conferences
    .map(normalizeConference)
    .filter((conference) => conference.deadlines.length > 0);

  renderFilters();
  renderBoard();
  updateLiveCountdowns();
  window.setInterval(updateLiveCountdowns, 1000);

  resetElement.addEventListener("click", function () {
    selectedSubjects = new Set(allSubjectCodes);
    syncUrl();
    renderFilters();
    renderBoard();
  });

  pastToggle.addEventListener("click", function () {
    archiveExpanded = !archiveExpanded;
    renderBoard();
  });

  function getInitialSubjectSelection() {
    const params = new URLSearchParams(window.location.search);
    const requested = (params.get("sub") || "")
      .split(",")
      .map((value) => value.trim().toUpperCase())
      .filter((value) => subjectMap.has(value));

    return new Set(requested.length ? requested : defaultSubjectCodes.length ? defaultSubjectCodes : allSubjectCodes);
  }

  function normalizeConference(conference) {
    const locations = normalizeStringArray(conference.locations || conference.location);
    const conferenceDates = normalizeStringArray(conference.conference_dates);
    const schedule = normalizeSchedule(conference.schedule, locations, conferenceDates);
    const conferenceYear = getConferenceYear(conference.title, schedule);
    const conferenceEndTimestamp = getConferenceEndTimestamp(schedule);
    const deadlines = (conference.deadlines || [])
      .map(function (deadline) {
        if (deadline.date === "TBD") {
          return {
            label: deadline.label || "Deadline",
            isPending: true,
            timestamp: null
          };
        }

        const hasExactTime = Boolean(deadline.time_label && deadline.time_24 && deadline.utc_offset);
        const timeLabel = deadline.time_label || "";
        const utcOffsetMinutes = getUtcOffsetMinutes(deadline.utc_offset);
        const displayDateObject = new Date(deadline.date + "T00:00:00");
        const dayDateObject = utcOffsetMinutes === null
          ? displayDateObject
          : new Date(deadline.date + "T00:00:00" + deadline.utc_offset);
        const dateObject = hasExactTime
          ? buildDeadlineDateObject(deadline.date, deadline.time_24, deadline.utc_offset)
          : new Date(deadline.date + "T24:00:00" + (utcOffsetMinutes === null ? "" : deadline.utc_offset));

        return {
          label: deadline.label || "Deadline",
          isPending: false,
          date: deadline.date,
          year: Number(String(deadline.date).slice(0, 4)),
          timeLabel: timeLabel,
          hasExactTime: hasExactTime,
          utcOffsetMinutes: utcOffsetMinutes,
          dayTimestamp: dayDateObject.getTime(),
          displayDateObject: displayDateObject,
          dateObject: dateObject,
          timestamp: dateObject.getTime()
        };
      })
      .filter(function (deadline) {
        return deadline.isPending || !Number.isNaN(deadline.timestamp);
      })
      .sort(function (left, right) {
        if (left.isPending !== right.isPending) {
          return left.isPending ? 1 : -1;
        }
        return left.timestamp - right.timestamp;
      });

    return {
      id: conference.id,
      title: conference.title,
      subjects: conference.subjects || [],
      website: conference.website || "",
      conferenceYear: conferenceYear,
      conferenceEndTimestamp: conferenceEndTimestamp,
      schedule: schedule,
      note: conference.note || "",
      deadlines: deadlines
    };
  }

  function renderFilters() {
    filtersElement.innerHTML = "";

    subjects.forEach(function (subject) {
      const button = document.createElement("button");
      const active = selectedSubjects.has(subject.code);

      button.type = "button";
      button.className = "deadline-filter" + (active ? " is-active" : "");
      button.textContent = subject.label;
      button.title = subject.name;
      button.setAttribute("aria-pressed", active ? "true" : "false");
      button.style.setProperty("--subject-color", subject.color);
      button.style.setProperty("--subject-soft", hexToRgba(subject.color, 0.14));
      button.addEventListener("click", function () {
        toggleSubject(subject.code);
      });

      filtersElement.appendChild(button);
    });

    resetElement.disabled = selectedSubjects.size === allSubjectCodes.length;
  }

  function toggleSubject(code) {
    if (selectedSubjects.has(code) && selectedSubjects.size === 1) {
      return;
    }

    if (selectedSubjects.has(code)) {
      selectedSubjects.delete(code);
    } else {
      selectedSubjects.add(code);
    }

    syncUrl();
    renderFilters();
    renderBoard();
  }

  function syncUrl() {
    const params = new URLSearchParams(window.location.search);

    if (selectedSubjects.size === allSubjectCodes.length) {
      params.delete("sub");
    } else {
      params.set("sub", Array.from(selectedSubjects).join(","));
    }

    const nextQuery = params.toString();
    const nextUrl = window.location.pathname + (nextQuery ? "?" + nextQuery : "") + window.location.hash;

    window.history.replaceState({}, "", nextUrl);
  }

  function renderBoard() {
    const now = new Date();
    const currentYear = now.getFullYear();
    const nowTimestamp = now.getTime();

    const visibleConferences = normalizedConferences
      .filter(function (conference) {
        return conference.subjects.some(function (subject) {
          return selectedSubjects.has(subject);
        });
      })
      .map(function (conference) {
        const nextDeadline =
          conference.deadlines.find(function (deadline) {
            return !deadline.isPending && deadline.timestamp > nowTimestamp;
          }) || null;
        const datedDeadlines = conference.deadlines.filter((deadline) => !deadline.isPending);
        const latestDeadline = datedDeadlines[datedDeadlines.length - 1] || null;
        const hasPendingDeadline = conference.deadlines.some((deadline) => deadline.isPending);

        return Object.assign({}, conference, {
          nextDeadline: nextDeadline,
          latestDeadline: latestDeadline,
          status: getConferenceStatus(
            nextDeadline,
            latestDeadline,
            conference.conferenceEndTimestamp,
            conference.conferenceYear,
            currentYear,
            nowTimestamp,
            hasPendingDeadline
          )
        });
      });

    const upcoming = visibleConferences
      .filter(function (conference) {
        return conference.status === "upcoming";
      })
      .sort(function (left, right) {
        if (!left.nextDeadline) {
          return right.nextDeadline ? 1 : 0;
        }
        if (!right.nextDeadline) {
          return -1;
        }
        return left.nextDeadline.timestamp - right.nextDeadline.timestamp;
      });

    const ongoing = visibleConferences
      .filter(function (conference) {
        return conference.status === "ongoing";
      })
      .sort(function (left, right) {
        return (right.latestDeadline ? right.latestDeadline.timestamp : 0) -
          (left.latestDeadline ? left.latestDeadline.timestamp : 0);
      });

    const archived = visibleConferences
      .filter(function (conference) {
        return conference.status === "archived";
      })
      .sort(function (left, right) {
        return (right.latestDeadline ? right.latestDeadline.timestamp : 0) -
          (left.latestDeadline ? left.latestDeadline.timestamp : 0);
      });

    renderSummary(visibleConferences.length, upcoming.length, ongoing.length, archived.length);
    renderSelectionStatus();
    renderSection(upcomingSection, upcomingGrid, upcomingCount, upcoming, "upcoming", now);
    renderSection(ongoingSection, ongoingGrid, ongoingCount, ongoing, "ongoing", now);
    renderSection(pastSection, pastGrid, pastCount, archived, "archived", now);
    renderMessage(visibleConferences.length, upcoming.length, ongoing.length, archived.length);
  }

  function getConferenceStatus(nextDeadline, latestDeadline, conferenceEndTimestamp, conferenceYear, currentYear, nowTimestamp, hasPendingDeadline) {
    if (nextDeadline) {
      return "upcoming";
    }

    if (hasPendingDeadline && (conferenceEndTimestamp
      ? conferenceEndTimestamp >= nowTimestamp
      : conferenceYear >= currentYear)) {
      return "upcoming";
    }

    if (conferenceEndTimestamp) {
      return conferenceEndTimestamp >= nowTimestamp ? "ongoing" : "archived";
    }

    if (conferenceYear > currentYear) {
      return "ongoing";
    }

    if (conferenceYear === currentYear) {
      return "ongoing";
    }

    if (latestDeadline && latestDeadline.year >= currentYear) {
      return "ongoing";
    }

    return "archived";
  }

  function renderSummary(totalVisible, upcomingCountValue, ongoingCountValue, archivedCountValue) {
    summaryElement.innerHTML =
      createStat(totalVisible, "venues visible") +
      createStat(upcomingCountValue, "upcoming") +
      createStat(ongoingCountValue, "upcoming conferences") +
      createStat(archivedCountValue, "archived");
  }

  function renderSelectionStatus() {
    const orderedSelectedSubjects = subjects.filter(function (subject) {
      return selectedSubjects.has(subject.code);
    });
    const showingLabel = '<span class="deadline-board__selection-label">Showing:</span>';

    if (orderedSelectedSubjects.length === allSubjectCodes.length) {
      selectionElement.innerHTML =
        showingLabel +
        '<span class="deadline-board__selection-text">all areas</span>';
      resetElement.textContent = "All areas";
      return;
    }

    selectionElement.innerHTML =
      showingLabel +
      orderedSelectedSubjects
        .map(function (subject) {
          return (
            '<span class="deadline-board__selection-chip" style="--subject-color: ' +
            subject.color +
            "; --subject-soft: " +
            hexToRgba(subject.color, 0.12) +
            '">' +
            escapeHtml(subject.label) +
            "</span>"
          );
        })
        .join("");

    resetElement.textContent = "Show all areas";
  }

  function createStat(value, label) {
    return (
      '<div class="deadline-board__stat">' +
      '<span class="deadline-board__stat-value">' + value + "</span>" +
      '<span class="deadline-board__stat-label">' + label + "</span>" +
      "</div>"
    );
  }

  function renderSection(sectionElement, gridElement, countElement, items, sectionKey, now) {
    sectionElement.hidden = items.length === 0;
    countElement.textContent = items.length ? getSectionCountLabel(items.length, sectionKey) : "";
    gridElement.innerHTML = renderSubjectGroups(items, now);

    if (sectionKey === "archived") {
      pastToggle.hidden = items.length === 0;
      pastToggle.setAttribute("aria-expanded", archiveExpanded ? "true" : "false");
      pastToggle.textContent = archiveExpanded ? "Hide archive" : "Show archive";
      gridElement.hidden = !archiveExpanded;
    } else {
      gridElement.hidden = false;
    }
  }

  function getSectionCountLabel(value, sectionKey) {
    if (sectionKey === "upcoming") {
      return countLabel(value, "deadline set");
    }

    if (sectionKey === "ongoing") {
      return countLabel(value, "venue");
    }

    return countLabel(value, "venue");
  }

  function renderSubjectGroups(items, now) {
    return subjects
      .map(function (subject) {
        const groupedItems = items.filter(function (conference) {
          return getPrimarySubjectCode(conference.subjects) === subject.code;
        });

        if (!groupedItems.length) {
          return "";
        }

        return (
          '<div class="deadline-board__subject-group">' +
          '<div class="deadline-board__subject-grid">' +
          groupedItems.map(function (conference) {
            return renderConferenceCard(conference, now);
          }).join("") +
          "</div>" +
          "</div>"
        );
      })
      .filter(Boolean)
      .join("");
  }

  function renderMessage(totalVisible, upcomingCountValue, ongoingCountValue, archivedCountValue) {
    if (!totalVisible) {
      messageElement.hidden = false;
      messageElement.textContent = "No venues match the current filters. Try adding another research area.";
      return;
    }

    if (!upcomingCountValue && ongoingCountValue) {
      messageElement.hidden = false;
      messageElement.textContent =
        "No upcoming deadlines remain in the current selection. Venues with passed deadlines but conference dates still ahead stay under upcoming conferences, while finished conferences move to the archive.";
      return;
    }

    if (!upcomingCountValue && archivedCountValue) {
      messageElement.hidden = false;
      messageElement.textContent =
        "No upcoming deadlines are in the current selection. Finished conferences are still shown in the archive for next-cycle planning.";
      return;
    }

    messageElement.hidden = true;
    messageElement.textContent = "";
  }

  function renderConferenceCard(conference, now) {
    const accent = getPrimarySubjectColor(conference.subjects);
    const subjectChips = conference.subjects
      .map(function (code) {
        const subject = subjectMap.get(code);

        return (
          '<span class="deadline-chip" style="--subject-color: ' +
          subject.color +
          "; --subject-soft: " +
          hexToRgba(subject.color, 0.14) +
          '" title="' +
          escapeHtml(subject.name) +
          '">' +
          escapeHtml(subject.label) +
          "</span>"
        );
      })
      .join("");

    const deadlineItems = renderDeadlineItems(conference.deadlines, now);

    const note = conference.note
      ? '<p class="deadline-card__note">' + escapeHtml(conference.note) + "</p>"
      : "";

    const statusLabel = conference.status === "upcoming" && !conference.nextDeadline
      ? "Dates TBD"
      : getStatusLabel(conference.status);
    const statusClass = "deadline-card__status deadline-card__status--" + conference.status;
    const scheduleItems = conference.schedule
      .map(function (entry) {
        const parts = [];

        if (entry.location) {
          parts.push(
            '<span class="deadline-card__schedule-part deadline-card__schedule-part--location">' +
            iconMapPin() +
            '<span>' + escapeHtml(entry.location) + "</span>" +
            "</span>"
          );
        }

        if (entry.dates) {
          parts.push(
            '<span class="deadline-card__schedule-part deadline-card__schedule-part--dates">' +
            iconCalendar() +
            '<span>' + escapeHtml(entry.dates) + "</span>" +
            "</span>"
          );
        }

        return parts.length
          ? '<div class="deadline-card__schedule-item">' + parts.join("") + "</div>"
          : "";
      })
      .filter(Boolean)
      .join("");

    const metaRow = scheduleItems
      ? '<div class="deadline-card__meta">' + scheduleItems + "</div>"
      : "";

    return (
      '<article class="deadline-card deadline-card--' +
      conference.status +
      '" style="--deadline-accent: ' +
      accent +
      "; --deadline-accent-soft: " +
      hexToRgba(accent, conference.status === "archived" ? 0.06 : conference.status === "ongoing" ? 0.09 : 0.12) +
      '">' +
      '<div class="deadline-card__header">' +
      '<div class="deadline-card__header-main">' +
      '<h4 class="deadline-card__title">' +
      (conference.website
        ? '<a href="' + escapeHtml(conference.website) + '" target="_blank" rel="noopener">' + escapeHtml(conference.title) + "</a>"
        : escapeHtml(conference.title)) +
      "</h4>" +
      "</div>" +
      '<div class="deadline-card__header-tags">' +
      '<div class="deadline-card__subjects">' +
      subjectChips +
      "</div>" +
      '<span class="' +
      statusClass +
      '">' +
      statusLabel +
      "</span>" +
      "</div>" +
      "</div>" +
      metaRow +
      '<div class="deadline-card__deadlines">' +
      deadlineItems +
      "</div>" +
      note +
      "</article>"
    );
  }

  function renderDeadlineItems(deadlines, now) {
    const phasedGroups = getPhasedDeadlineGroups(deadlines);

    if (phasedGroups) {
      return (
        '<div class="deadline-card__deadline-groups">' +
        phasedGroups
          .map(function (group) {
            return (
              '<section class="deadline-card__deadline-group">' +
              '<div class="deadline-card__deadline-group-label" title="' +
              escapeHtml(group.fullLabel) +
              '">' +
              escapeHtml(group.fullLabel) +
              "</div>" +
              '<div class="deadline-card__deadline-group-items">' +
              group.items
                .map(function (item) {
                  return renderDeadlineItem(item.deadline, now, item.displayLabel, {
                    fullLabel: item.fullLabel
                  });
                })
                .join("") +
              "</div>" +
              "</section>"
            );
          })
          .join("") +
        "</div>"
      );
    }

    return deadlines
      .map(function (deadline) {
        return renderDeadlineItem(deadline, now, deadline.label);
      })
      .join("");
  }

  function renderDeadlineItem(deadline, now, displayLabel, options) {
    const config = options || {};
    const isElapsed = !deadline.isPending && deadline.timestamp <= now.getTime();
    const countdownLabel = getCountdownLabel(deadline, now);
    const countdownBadge = countdownLabel
      ? '<span class="deadline-card__deadline-badge" data-deadline-timestamp="' +
        deadline.timestamp +
        '" data-day-timestamp="' +
        deadline.dayTimestamp +
        '" data-has-exact-time="' +
        (deadline.hasExactTime ? "true" : "false") +
        '" data-utc-offset-minutes="' +
        (deadline.utcOffsetMinutes === null ? "" : deadline.utcOffsetMinutes) +
        '">' +
        escapeHtml(countdownLabel) +
        "</span>"
      : "";
    const timeParts = getDisplayTimeParts(deadline.timeLabel);
    const timeLabelMarkup = timeParts.time
      ? '<span class="deadline-card__deadline-time">' + escapeHtml(timeParts.time) + "</span>"
      : "";
    const timeZoneMarkup = timeParts.zone
      ? '<span class="deadline-card__deadline-zone">' + escapeHtml(timeParts.zone) + "</span>"
      : "";
    const deadlineClassName =
      "deadline-card__deadline" +
      (config.compact ? " deadline-card__deadline--compact" : "") +
      (isElapsed ? " deadline-card__deadline--elapsed" : "");
    const separatorMarkup = config.compact
      ? ""
      : '<span class="deadline-card__deadline-separator" aria-hidden="true">|</span>';
    const labelTitle = config.fullLabel
      ? ' title="' + escapeHtml(config.fullLabel) + '"'
      : "";
    const dateMarkup = deadline.isPending
      ? '<span title="To be determined">TBD</span>'
      : '<time datetime="' + deadline.date + '">' + dateFormatter.format(deadline.displayDateObject) + "</time>";

    return (
      '<div class="' + deadlineClassName + '">' +
      '<span class="deadline-card__deadline-label"' +
      labelTitle +
      ">" +
      escapeHtml(displayLabel) +
      "</span>" +
      separatorMarkup +
      '<span class="deadline-card__deadline-date">' +
      dateMarkup +
      timeLabelMarkup +
      timeZoneMarkup +
      "</span>" +
      countdownBadge +
      "</div>"
    );
  }

  function getPhasedDeadlineGroups(deadlines) {
    const groups = new Map();
    const orderedGroups = [];
    let parsedCount = 0;

    deadlines.forEach(function (deadline) {
      const parsed = parsePhasedDeadlineLabel(deadline.label);

      if (!parsed) {
        return;
      }

      parsedCount += 1;

      if (!groups.has(parsed.groupKey)) {
        groups.set(parsed.groupKey, {
          sortKey: parsed.sortKey,
          shortLabel: parsed.shortGroupLabel,
          fullLabel: parsed.fullGroupLabel,
          items: []
        });
        orderedGroups.push(parsed.groupKey);
      }

        groups.get(parsed.groupKey).items.push({
          deadline: deadline,
          displayLabel: parsed.displayItemLabel,
          fullLabel: deadline.label,
          itemOrder: parsed.itemOrder
        });
      });

    if (parsedCount !== deadlines.length || groups.size < 2 || groups.size !== orderedGroups.length) {
      return null;
    }

    return orderedGroups
      .map(function (groupKey) {
        const group = groups.get(groupKey);

        group.items.sort(function (left, right) {
          if (left.itemOrder !== right.itemOrder) {
            return left.itemOrder - right.itemOrder;
          }

          return left.deadline.timestamp - right.deadline.timestamp;
        });

        return group;
      })
      .sort(function (left, right) {
        return left.sortKey - right.sortKey;
      });
  }

  function parsePhasedDeadlineLabel(label) {
    const normalized = String(label || "").trim();
    const match = normalized.match(/^(Cycle|Round)\s+(\d+)\s+(Abstract|Paper|Full paper)$/i);

    if (!match) {
      return null;
    }

    const phaseType = match[1].toLowerCase();
    const phaseIndex = Number(match[2]);
    const itemType = match[3].toLowerCase();
    const phasePrefix = phaseType === "round" ? "R" : "C";
    const isAbstract = itemType === "abstract";

    return {
      groupKey: phaseType + "-" + phaseIndex,
      sortKey: phaseIndex,
      shortGroupLabel: phasePrefix + phaseIndex,
      fullGroupLabel: match[1] + " #" + phaseIndex,
      displayItemLabel: isAbstract ? "Abstract" : "Full paper",
      itemOrder: isAbstract ? 0 : 1
    };
  }

  function getPrimarySubjectColor(subjectCodes) {
    const first = subjectMap.get(subjectCodes[0]);

    return first ? first.color : "#0055bb";
  }

  function getPrimarySubjectCode(subjectCodes) {
    if (!subjectCodes || !subjectCodes.length) {
      return "";
    }

    const visibleSubjectCode = subjectCodes.find(function (code) {
      return selectedSubjects.has(code);
    });

    return visibleSubjectCode || subjectCodes[0];
  }

  function getStatusLabel(status) {
    if (status === "ongoing") {
      return "Conference Soon";
    }

    if (status === "archived") {
      return "Archived";
    }

    return "Upcoming";
  }

  function countLabel(value, noun) {
    return value + " " + noun + (value === 1 ? "" : "s");
  }

  function getCountdownLabel(deadline, now) {
    if (deadline.isPending) {
      return "";
    }

    if (deadline.hasExactTime) {
      const totalSeconds = Math.ceil((deadline.timestamp - now.getTime()) / 1000);

      if (totalSeconds <= 0) {
        return "";
      }

      const days = Math.floor(totalSeconds / 86400);
      const hours = Math.floor((totalSeconds % 86400) / 3600);
      const minutes = Math.floor((totalSeconds % 3600) / 60);
      const seconds = totalSeconds % 60;

      if (days > 0) {
        return days + "d " + formatClock(hours) + ":" + formatClock(minutes) + ":" + formatClock(seconds);
      }

      return formatClock(hours) + ":" + formatClock(minutes) + ":" + formatClock(seconds);
    }

    const startOfTodayTimestamp = getStartOfDayTimestamp(now, deadline.utcOffsetMinutes);
    const daysLeft = Math.round((deadline.dayTimestamp - startOfTodayTimestamp) / 86400000);

    if (daysLeft < 0) {
      return "";
    }

    if (daysLeft === 0) {
      return "Today";
    }

    if (daysLeft === 1) {
      return "Tomorrow";
    }

    return createCountdownPart(daysLeft, "d");
  }

  function getDisplayTimeParts(timeLabel) {
    const normalized = String(timeLabel || "").trim();

    if (!normalized) {
      return { time: "", zone: "" };
    }

    const parts = normalized.split(/\s+/);

    if (parts.length === 1) {
      return /^AOE$/i.test(normalized)
        ? { time: "", zone: normalized }
        : { time: normalized, zone: "" };
    }

    return {
      time: parts.slice(0, -1).join(" "),
      zone: parts[parts.length - 1]
    };
  }

  function buildDeadlineDateObject(date, time24, utcOffset) {
    return new Date(date + "T" + time24 + ":00" + utcOffset);
  }

  function getUtcOffsetMinutes(utcOffset) {
    const match = String(utcOffset || "").match(/^([+-])(\d{2}):([0-5]\d)$/);

    if (!match || Number(match[2]) > 23) {
      return null;
    }

    const minutes = Number(match[2]) * 60 + Number(match[3]);
    return match[1] === "-" ? -minutes : minutes;
  }

  function getStartOfDayTimestamp(now, utcOffsetMinutes) {
    const startOfToday = new Date(now);

    if (!Number.isFinite(utcOffsetMinutes)) {
      startOfToday.setHours(0, 0, 0, 0);
      return startOfToday.getTime();
    }

    // Compare calendar dates in the declared timezone without inventing a clock time.
    const offsetMilliseconds = utcOffsetMinutes * 60000;
    startOfToday.setTime(startOfToday.getTime() + offsetMilliseconds);
    startOfToday.setUTCHours(0, 0, 0, 0);
    return startOfToday.getTime() - offsetMilliseconds;
  }

  function updateLiveCountdowns() {
    const badges = board.querySelectorAll(".deadline-card__deadline-badge[data-deadline-timestamp]");
    const now = new Date();
    let needsRerender = false;

    badges.forEach(function (badge) {
      const deadline = {
        timestamp: Number(badge.dataset.deadlineTimestamp),
        dayTimestamp: Number(badge.dataset.dayTimestamp),
        hasExactTime: badge.dataset.hasExactTime === "true",
        utcOffsetMinutes: badge.dataset.utcOffsetMinutes
          ? Number(badge.dataset.utcOffsetMinutes)
          : null
      };
      const nextLabel = getCountdownLabel(deadline, now);

      if (!nextLabel) {
        needsRerender = true;
        return;
      }

      if (badge.textContent !== nextLabel) {
        badge.textContent = nextLabel;
      }
    });

    if (needsRerender) {
      renderBoard();
    }
  }

  function createCountdownPart(value, unit) {
    return value + unit;
  }

  function formatCountdownParts(parts) {
    return parts.filter(Boolean).join(" ");
  }

  function formatClock(value) {
    return String(value).padStart(2, "0");
  }

  function normalizeStringArray(value) {
    if (Array.isArray(value)) {
      return value.filter(Boolean);
    }

    if (typeof value === "string" && value.trim()) {
      return [value.trim()];
    }

    return [];
  }

  function normalizeSchedule(scheduleValue, locations, conferenceDates) {
    if (Array.isArray(scheduleValue) && scheduleValue.length) {
      return scheduleValue
        .map(function (entry) {
          return {
            location: entry.location || "",
            dates: entry.dates || ""
          };
        })
        .filter(function (entry) {
          return entry.location || entry.dates;
        });
    }

    const count = Math.max(locations.length, conferenceDates.length);
    const result = [];

    for (let index = 0; index < count; index += 1) {
      const location = locations[index] || (count === 1 ? locations[0] : "");
      const dates = conferenceDates[index] || (count === 1 ? conferenceDates[0] : "");

      if (location || dates) {
        result.push({ location: location, dates: dates });
      }
    }

    return result;
  }

  function getConferenceYear(title, schedule) {
    const scheduleYear = (schedule || []).reduce(function (year, entry) {
      return year || extractYear(entry.dates);
    }, 0);

    return scheduleYear || extractYear(title);
  }

  function getConferenceEndTimestamp(schedule) {
    return (schedule || []).reduce(function (latest, entry) {
      const nextTimestamp = parseScheduleEndTimestamp(entry.dates);

      return nextTimestamp > latest ? nextTimestamp : latest;
    }, 0);
  }

  function parseScheduleEndTimestamp(value) {
    const normalized = String(value || "")
      .replace(/\s+/g, " ")
      .trim();

    if (!normalized) {
      return 0;
    }

    const crossMonthMatch = normalized.match(
      /^([A-Za-z]+)\s+\d{1,2}\s*[-–—]\s*([A-Za-z]+)\s+(\d{1,2}),\s*(20\d{2})$/
    );

    if (crossMonthMatch) {
      return buildDateTimestamp(crossMonthMatch[4], crossMonthMatch[2], crossMonthMatch[3]);
    }

    const sameMonthMatch = normalized.match(
      /^([A-Za-z]+)\s+\d{1,2}\s*[-–—]\s*(\d{1,2}),\s*(20\d{2})$/
    );

    if (sameMonthMatch) {
      return buildDateTimestamp(sameMonthMatch[3], sameMonthMatch[1], sameMonthMatch[2]);
    }

    const singleDayMatch = normalized.match(/^([A-Za-z]+)\s+(\d{1,2}),\s*(20\d{2})$/);

    if (singleDayMatch) {
      return buildDateTimestamp(singleDayMatch[3], singleDayMatch[1], singleDayMatch[2]);
    }

    return 0;
  }

  function buildDateTimestamp(year, monthLabel, day) {
    const monthIndex = monthMap[String(monthLabel || "").slice(0, 3).toLowerCase()];

    if (monthIndex === undefined) {
      return 0;
    }

    const timestamp = new Date(
      Number(year),
      monthIndex,
      Number(day),
      23,
      59,
      59,
      999
    ).getTime();

    return Number.isNaN(timestamp) ? 0 : timestamp;
  }

  function extractYear(value) {
    const match = String(value || "").match(/\b(20\d{2})\b/);

    return match ? Number(match[1]) : 0;
  }

  function iconMapPin() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-6-5.33-6-11a6 6 0 1 1 12 0c0 5.67-6 11-6 11Z"></path><circle cx="12" cy="10" r="2.5"></circle></svg>';
  }

  function iconCalendar() {
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="2.2"></rect><path d="M7.5 3.5v3"></path><path d="M16.5 3.5v3"></path><path d="M3.5 9.5h17"></path></svg>';
  }

  function hexToRgba(hex, alpha) {
    const trimmed = hex.replace("#", "");
    const normalized = trimmed.length === 3
      ? trimmed.split("").map(function (part) { return part + part; }).join("")
      : trimmed;

    const red = parseInt(normalized.slice(0, 2), 16);
    const green = parseInt(normalized.slice(2, 4), 16);
    const blue = parseInt(normalized.slice(4, 6), 16);

    return "rgba(" + red + ", " + green + ", " + blue + ", " + alpha + ")";
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/\"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
})();
