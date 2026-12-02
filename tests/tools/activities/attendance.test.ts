import { describe, expect, it } from "vitest";
import { attendanceHtmlToText, failureKey, openSessionIds } from "../../../src/tools/activities/attendance.js";

// Shape copied from a live mod_attendance mobile_view_activity response.
const summary = `<div class="attendance_mobile_view_page">
  <ion-row><ion-col>{{ 'plugin.mod_attendance.sessionscompleted' | translate }}</ion-col><ion-col>24</ion-col></ion-row>
  <ion-row><ion-col>{{ 'plugin.mod_attendance.percentagesessionscompleted' | translate }}</ion-col><ion-col>81,3%</ion-col></ion-row>
</div>`;

describe("attendanceHtmlToText", () => {
  it("turns translation placeholders into readable labels", () => {
    const text = attendanceHtmlToText(summary);
    expect(text).toContain("sessionscompleted: 24");
    expect(text).toContain("percentagesessionscompleted: 81,3%");
    expect(text).not.toContain("{{");
  });
});

// The button mod_attendance's templates/mobile_view_page_latest.mustache (MOODLE_401_STABLE)
// renders for a session the student can still mark, with values filled in.
const openSession = (sessid: number) =>
  `<ion-button core-site-plugins-new-content component="mod_attendance" method="mobile_user_form" ` +
  `[args]="{cmid: 1579780, courseid: 42, sessid: ${sessid}, timestamp: 1796168530}">` +
  `{{ 'plugin.mod_attendance.submitattendance' | translate }}</ion-button>`;

describe("openSessionIds", () => {
  it("finds the session ids of the plugin's 'submit attendance' buttons, without duplicates", () => {
    expect(openSessionIds(summary + openSession(901) + openSession(902) + openSession(901))).toEqual([901, 902]);
  });

  it("returns nothing when no session is open", () => {
    expect(openSessionIds(summary)).toEqual([]);
  });
});

describe("failureKey", () => {
  it("detects the plugin's failure messages, as its templates render them", () => {
    const message = `<span class="messages"><ion-label>{{ 'plugin.mod_attendance.incorrectpasswordshort' | translate }}</ion-label></span>`;
    expect(failureKey(summary + message + openSession(901))).toBe("incorrectpasswordshort");
    expect(failureKey(summary + openSession(901))).toBeUndefined();
  });
});
