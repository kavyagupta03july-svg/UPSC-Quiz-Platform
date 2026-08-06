import {
  AngularNodeAppEngine,
  createNodeRequestHandler,
  isMainModule,
  writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import {join} from 'node:path';

const browserDistFolder = join(import.meta.dirname, '../browser');

const app = express();
app.use(express.json());
const angularApp = new AngularNodeAppEngine();

import { GoogleGenAI } from '@google/genai';
const ai = new GoogleGenAI({ apiKey: process.env['GEMINI_API_KEY'], httpOptions: { headers: { 'User-Agent': 'aistudio-build' } } });

interface Question {
  id: string;
  text: string;
  options: string[];
  correctAnswer?: string; // Hidden from frontend when sending
}

interface Subject {
  id: string;
  name: string;
  questions: Question[];
}

const subjectsData: Subject[] = [
  {
    id: 'polity',
    name: 'Indian Polity',
    questions: [
      { id: 'pol1', text: 'Which of the following schedules of the Constitution of India contains provisions regarding anti-defection?', options: ['Second Schedule', 'Fifth Schedule', 'Eighth Schedule', 'Tenth Schedule'], correctAnswer: 'Tenth Schedule' },
      { id: 'pol2', text: 'The power to increase the number of judges in the Supreme Court of India is vested in:', options: ['The President of India', 'The Parliament', 'The Chief Justice of India', 'The Law Commission'], correctAnswer: 'The Parliament' },
      { id: 'pol3', text: 'Which Article of the Indian Constitution empowers the President to declare a National Emergency?', options: ['Article 352', 'Article 356', 'Article 360', 'Article 370'], correctAnswer: 'Article 352' },
      { id: 'pol4', text: 'Who has the right to seek advisory opinion of the Supreme Court of India on any question of law or fact?', options: ['Prime Minister', 'President', 'Governor', 'Any High Court'], correctAnswer: 'President' },
      { id: 'pol5', text: 'The concept of "Judicial Review" in India has been borrowed from the Constitution of:', options: ['UK', 'USA', 'USSR', 'Australia'], correctAnswer: 'USA' },
    ]
  },
  {
    id: 'history',
    name: 'Modern Indian History',
    questions: [
      { id: 'his1', text: 'Who was the Governor-General of India during the Revolt of 1857?', options: ['Lord Dalhousie', 'Lord Canning', 'Lord Lytton', 'Lord Rippon'], correctAnswer: 'Lord Canning' },
      { id: 'his2', text: 'The Ilbert Bill controversy was related to the:', options: ['Imposition of restrictions the Indians to carry arms', 'Imposition of restrictions on newspapers and magazines published in Indian languages', 'Removal of disqualifications imposed on the Indian magistrates with regard to the trial of the Europeans', 'Removal of a duty on imported cotton cloth'], correctAnswer: 'Removal of disqualifications imposed on the Indian magistrates with regard to the trial of the Europeans' },
      { id: 'his3', text: 'In which year did the partition of Bengal take place?', options: ['1903', '1905', '1907', '1911'], correctAnswer: '1905' },
      { id: 'his4', text: 'Who among the following was the founder of the Swaraj Party?', options: ['Motilal Nehru', 'Jawaharlal Nehru', 'Mahatma Gandhi', 'Bal Gangadhar Tilak'], correctAnswer: 'Motilal Nehru' },
      { id: 'his5', text: 'The Rowlatt Act was passed in the year:', options: ['1917', '1919', '1921', '1923'], correctAnswer: '1919' },
    ]
  },
  {
    id: 'geography',
    name: 'Indian Geography',
    questions: [
      { id: 'geo1', text: 'Which of the following is the longest river in Peninsular India?', options: ['Narmada', 'Godavari', 'Krishna', 'Mahanadi'], correctAnswer: 'Godavari' },
      { id: 'geo2', text: 'The state of Sikkim is surrounded by which of the following countries?', options: ['China, Nepal, Bhutan', 'China, Nepal, Bangladesh', 'China, Bhutan, Myanmar', 'Nepal, Bhutan, Bangladesh'], correctAnswer: 'China, Nepal, Bhutan' },
      { id: 'geo3', text: 'Which of the following passes connects Srinagar to Leh?', options: ['Rohtang Pass', 'Nathu La', 'Zoji La', 'Shipki La'], correctAnswer: 'Zoji La' },
      { id: 'geo4', text: 'Laterite soils in India are found mostly in:', options: ['Northern plains', 'Coastal regions', 'Western Ghats and Eastern Ghats', 'Desert regions'], correctAnswer: 'Western Ghats and Eastern Ghats' },
      { id: 'geo5', text: 'Which of the following is not a Kharif crop?', options: ['Rice', 'Maize', 'Cotton', 'Wheat'], correctAnswer: 'Wheat' },
    ]
  }
];

interface LeaderboardEntry {
  name: string;
  subject: string;
  score: number;
  date: string;
}

const leaderboard: LeaderboardEntry[] = [];

app.get('/api/subjects', (req, res) => {
  // Send subjects without correct answers
  const safeSubjects = subjectsData.map(sub => ({
    id: sub.id,
    name: sub.name,
    questions: sub.questions.map(q => ({
      id: q.id,
      text: q.text,
      options: q.options
    }))
  }));
  res.json(safeSubjects);
});

app.post('/api/practice-evaluate', async (req, res) => {
  try {
    const { subjectId, questionId, answer } = req.body;
    const subject = subjectsData.find(s => s.id === subjectId);
    const question = subject?.questions.find(q => q.id === questionId);
    
    if (!question) {
      res.status(404).json({ error: 'Question not found' });
      return;
    }

    const isCorrect = answer === question.correctAnswer;
    
    // Generate AI feedback
    const prompt = `A student is practicing for a quiz. 
Question: ${question.text}
Correct Answer: ${question.correctAnswer}
Student's Answer: ${answer || 'No answer provided'}

The student's answer is ${isCorrect ? 'correct' : 'incorrect'}.
Provide a brief, encouraging 2-sentence explanation of why the correct answer is right and a small tip to remember it.`;

    let aiFeedback = 'Feedback generation is currently unavailable due to high demand. Please try again later.';
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });
      aiFeedback = response.text || aiFeedback;
    } catch (e) {
      console.error("AI Generation Error:", e);
    }

    res.json({
      isCorrect,
      correctAnswer: question.correctAnswer,
      feedback: aiFeedback
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to evaluate' });
  }
});

app.post('/api/test-evaluate', async (req, res) => {
  try {
    const { name, subjectId, answers } = req.body; // answers is a record of questionId -> answer string
    const subject = subjectsData.find(s => s.id === subjectId);
    
    if (!subject) {
      res.status(404).json({ error: 'Subject not found' });
      return;
    }

    let score = 0;
    let correctCount = 0;
    let wrongCount = 0;
    let unattemptedCount = 0;

    const detailedResults: { question: string, status: string }[] = [];

    subject.questions.forEach(q => {
      const studentAnswer = answers[q.id];
      if (!studentAnswer) {
        unattemptedCount++;
        detailedResults.push({ question: q.text, status: 'unattempted' });
      } else if (studentAnswer === q.correctAnswer) {
        score += 4;
        correctCount++;
        detailedResults.push({ question: q.text, status: 'correct' });
      } else {
        score -= 1;
        wrongCount++;
        detailedResults.push({ question: q.text, status: 'incorrect' });
      }
    });

    // Save to leaderboard
    leaderboard.push({
      name: name || 'Anonymous',
      subject: subject.name,
      score,
      date: new Date().toISOString()
    });
    leaderboard.sort((a, b) => b.score - a.score);

    const prompt = `A student just completed a test in ${subject.name}.
Total Questions: ${subject.questions.length}
Correct: ${correctCount}
Incorrect: ${wrongCount}
Unattempted: ${unattemptedCount}
Final Score: ${score} (Scoring: +4 for correct, -1 for incorrect)

Provide a short, constructive paragraph giving feedback on their overall performance and suggestions for improvement based on their right/wrong ratio. Keep it supportive.`;

    let aiFeedback = 'AI analysis is currently unavailable due to high demand. Great effort on completing the test!';
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-2.5-flash',
        contents: prompt,
      });
      aiFeedback = response.text || aiFeedback;
    } catch (e) {
      console.error("AI Generation Error:", e);
    }

    res.json({
      score,
      correctCount,
      wrongCount,
      unattemptedCount,
      feedback: aiFeedback
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Failed to evaluate test' });
  }
});

app.get('/api/leaderboard', (req, res) => {
  res.json(leaderboard.slice(0, 50)); // Return top 50
});

/**
 * Serve static files from /browser
 */
app.use(
  express.static(browserDistFolder, {
    maxAge: '1y',
    index: false,
    redirect: false,
  }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
app.use((req, res, next) => {
  angularApp
    .handle(req)
    .then((response) =>
      response ? writeResponseToNodeResponse(response, res) : next(),
    )
    .catch(next);
});

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `PORT` environment variable, or defaults to 4000.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  const port = process.env['PORT'] || 4000;
  app.listen(port, (error) => {
    if (error) {
      throw error;
    }

    console.log(`Node Express server listening on http://localhost:${port}`);
  });
}

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(app);
