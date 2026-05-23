import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const dbId = !firebaseConfig.firestoreDatabaseId || firebaseConfig.firestoreDatabaseId === 'default' ? undefined : firebaseConfig.firestoreDatabaseId;
export const db = getFirestore(app, dbId); /* CRITICAL: The app will break without this line */
export const auth = getAuth(app);
