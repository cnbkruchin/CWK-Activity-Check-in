/**
 * Cloud Functions: ระบบบันทึกการเข้าร่วมกิจกรรมนักเรียน
 * งานกิจการนักเรียน โรงเรียนจุนวิทยาคม จ.พะเยา
 */
import "./config";

export { studentLogin, renewStudentToken, resolveLogin, linkPersonalEmail, unlinkPersonalEmail } from "./handlers/auth";
export { registerSession, endSession, requestDeviceTransfer, reviewDeviceTransfer, resetStudentDevice } from "./handlers/sessions";
export { submitConsent, enrollFace, reviewFace, withdrawConsent } from "./handlers/face";
export {
  upsertActivity,
  setActivityStatus,
  extendActivity,
  setKioskOverride,
  getQrToken,
  addActivityPhoto,
  regenerateKioskPin,
} from "./handlers/activities";
export { purgeActivity } from "./handlers/purge";
export { checkActivityRequest, saveActivityRequest, withdrawActivityRequest, reviewActivityRequest } from "./handlers/activityRequests";
export { getCheckInContext, checkIn, checkOut, teacherCheckIn, editAttendance, getStudentCards } from "./handlers/checkin";
export {
  createKiosk,
  newKioskPairingCode,
  kioskPair,
  revokeKiosk,
  kioskOpenActivity,
  kioskSubmit,
  kioskStatus,
} from "./handlers/kiosk";
export { onLeaveCreated, onAppealCreated, reviewLeave, recordLeave, reviewAppeal } from "./handlers/requests";
export { upsertSemester, processSemester, adjustPoints, refreshClassResults } from "./handlers/results";
export { importStudents, upsertTeacher, importTeachers, setClassAdvisors, setStudentStatus, saveSettings } from "./handlers/admin";
export { schoolYearPlan, startSchoolYear } from "./handlers/schoolYear";
export { manageModules } from "./handlers/modules";
export { getStudentRecord } from "./handlers/record";
export { resetTeacherPasswords } from "./handlers/passwords";
export { startEmailVerification, confirmEmail } from "./handlers/email";
export { saveStudentGroup, deleteStudentGroup, previewTargets } from "./handlers/groups";
export { saveCertificateTemplate, deleteCertificateTemplate, saveConsentLetter } from "./handlers/documents";
export { saveAwardRules, refreshAwardScores, approveAwards, revokeAward, setAwardCertificate, getAwardCertificate } from "./handlers/awards";
export { verifyCertificate, syncCertRegister } from "./handlers/certRegister";
export { getContest, saveAwardOpinion, announceAwards } from "./handlers/contest";
export { giveMerit, removeMerit, rateActivity, getActivityRatings } from "./handlers/merit";
export { advisorCheckIn, setAdvisorPresence, saveActivityReport, getActivityPhotos } from "./handlers/followUp";
export { onAttendanceWritten, onActivityWritten } from "./handlers/live";
export { dailyReport, runDailyReport, exportBehaviorScores } from "./handlers/reports";
export { autoCloseActivities, nightlyProcessing, dailyCleanup } from "./handlers/scheduled";
export { serverTime, getAppSettings, registerPushToken, unregisterPushToken } from "./handlers/misc";
