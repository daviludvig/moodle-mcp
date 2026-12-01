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

describe("openSessionIds", () => {
  it("finds session ids in the template's arguments, without duplicates", () => {
    const html = `<ion-button core-site-plugins-new-content [args]="{cmid: 5, courseid: 2, sessid: 901}">Mark</ion-button>
      <ion-button [args]='{"sessid": "902"}'></ion-button><a data-sessid="901"></a>`;
    expect(openSessionIds(html)).toEqual([901, 902]);
  });

  it("returns nothing when no session is open", () => {
    expect(openSessionIds(summary)).toEqual([]);
  });
});

describe("failureKey", () => {
  it("detects the plugin's failure messages", () => {
    expect(failureKey("{{ 'plugin.mod_attendance.incorrectpasswordshort' | translate }}")).toBe("incorrectpasswordshort");
    expect(failureKey(summary)).toBeUndefined();
  });
});
