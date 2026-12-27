// Realtime Database (สถานะออนไลน์ของเครื่อง) แยกไฟล์ไว้ให้โหลดหลังหน้าแรกแสดงแล้ว
import { connectDatabaseEmulator, getDatabase } from "firebase/database";
import { app, useEmulators } from "../firebase";

export const rtdb = getDatabase(app);
if (useEmulators) connectDatabaseEmulator(rtdb, "127.0.0.1", 9000);
