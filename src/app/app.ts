import { ChangeDetectionStrategy, Component, signal, OnInit, OnDestroy, computed, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';

interface Question {
  id: string;
  text: string;
  options: string[];
}

interface Subject {
  id: string;
  name: string;
  questions: Question[];
}

interface LeaderboardEntry {
  name: string;
  subject: string;
  score: number;
  date: string;
}

interface TestResult {
  score: number;
  correctCount: number;
  wrongCount: number;
  unattemptedCount: number;
  feedback: string;
}

interface PracticeFeedback {
  isCorrect: boolean;
  correctAnswer: string;
  feedback: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-root',
  imports: [CommonModule, ReactiveFormsModule, MatIconModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit, OnDestroy {
  private http = inject(HttpClient);
  private fb = inject(FormBuilder);

  view = signal<'home' | 'practice' | 'test' | 'testResult'>('home');
  
  subjects = signal<Subject[]>([]);
  leaderboard = signal<LeaderboardEntry[]>([]);
  
  selectedSubject = signal<Subject | null>(null);
  
  // Forms
  setupForm = this.fb.group({
    name: ['', Validators.required],
    subjectId: ['', Validators.required],
    mode: ['practice', Validators.required]
  });

  // Test Mode State
  testQuestions = signal<Question[]>([]);
  currentTestQuestionIndex = signal<number>(0);
  testAnswers = signal<Record<string, string>>({});
  isSubmittingTest = signal<boolean>(false);
  testResult = signal<TestResult | null>(null);

  timeRemaining = signal<number>(0);
  timerInterval: any;

  formattedTime = computed(() => {
    const m = Math.floor(this.timeRemaining() / 60);
    const s = this.timeRemaining() % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  });

  // Practice Mode State
  currentPracticeQuestionIndex = signal<number>(0);
  practiceSelectedOption = signal<string | null>(null);
  practiceFeedback = signal<PracticeFeedback | null>(null);
  isSubmittingPractice = signal<boolean>(false);

  ngOnInit() {
    this.fetchSubjects();
    this.fetchLeaderboard();
  }

  ngOnDestroy() {
    this.clearTimer();
  }

  fetchSubjects() {
    this.http.get<Subject[]>('/api/subjects').subscribe(data => {
      this.subjects.set(data);
    });
  }

  fetchLeaderboard() {
    this.http.get<LeaderboardEntry[]>('/api/leaderboard').subscribe(data => {
      this.leaderboard.set(data);
    });
  }

  start() {
    if (this.setupForm.invalid) return;
    
    const { subjectId, mode } = this.setupForm.value;
    const subject = this.subjects().find(s => s.id === subjectId) || null;
    this.selectedSubject.set(subject);
    
    if (subject) {
      if (mode === 'test') {
        this.testQuestions.set(subject.questions);
        this.currentTestQuestionIndex.set(0);
        this.testAnswers.set({});
        this.timeRemaining.set(subject.questions.length * 60);
        this.view.set('test');
        this.startTimer();
      } else {
        this.currentPracticeQuestionIndex.set(0);
        this.practiceSelectedOption.set(null);
        this.practiceFeedback.set(null);
        this.view.set('practice');
      }
    }
  }

  startTimer() {
    this.clearTimer();
    this.timerInterval = setInterval(() => {
      if (this.timeRemaining() > 0) {
        this.timeRemaining.update(t => t - 1);
      } else {
        this.submitTest();
      }
    }, 1000);
  }

  clearTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  // --- Test Mode ---
  get currentTestQuestion(): Question | undefined {
    return this.testQuestions()[this.currentTestQuestionIndex()];
  }

  selectTestOption(option: string) {
    const qId = this.currentTestQuestion?.id;
    if (qId) {
      this.testAnswers.update(answers => ({ ...answers, [qId]: option }));
    }
  }

  nextTestQuestion() {
    if (this.currentTestQuestionIndex() < this.testQuestions().length - 1) {
      this.currentTestQuestionIndex.update(i => i + 1);
    }
  }

  prevTestQuestion() {
    if (this.currentTestQuestionIndex() > 0) {
      this.currentTestQuestionIndex.update(i => i - 1);
    }
  }

  submitTest() {
    this.clearTimer();
    this.isSubmittingTest.set(true);
    const payload = {
      name: this.setupForm.value.name,
      subjectId: this.selectedSubject()?.id,
      answers: this.testAnswers()
    };
    
    this.http.post<TestResult>('/api/test-evaluate', payload).subscribe({
      next: (result) => {
        this.testResult.set(result);
        this.isSubmittingTest.set(false);
        this.view.set('testResult');
        this.fetchLeaderboard(); // Update leaderboard
      },
      error: () => {
        this.isSubmittingTest.set(false);
      }
    });
  }

  // --- Practice Mode ---
  get currentPracticeQuestion(): Question | undefined {
    return this.selectedSubject()?.questions[this.currentPracticeQuestionIndex()];
  }

  selectPracticeOption(option: string) {
    if (this.practiceFeedback()) return; // Don't allow changing after submit
    this.practiceSelectedOption.set(option);
  }

  submitPracticeAnswer() {
    if (!this.practiceSelectedOption()) return;
    this.isSubmittingPractice.set(true);
    
    const payload = {
      subjectId: this.selectedSubject()?.id,
      questionId: this.currentPracticeQuestion?.id,
      answer: this.practiceSelectedOption()
    };
    
    this.http.post<PracticeFeedback>('/api/practice-evaluate', payload).subscribe({
      next: (feedback) => {
        this.practiceFeedback.set(feedback);
        this.isSubmittingPractice.set(false);
      },
      error: () => {
        this.isSubmittingPractice.set(false);
      }
    });
  }

  nextPracticeQuestion() {
    const subject = this.selectedSubject();
    if (subject && this.currentPracticeQuestionIndex() < subject.questions.length - 1) {
      this.currentPracticeQuestionIndex.update(i => i + 1);
      this.practiceSelectedOption.set(null);
      this.practiceFeedback.set(null);
    } else {
      this.goHome();
    }
  }

  goHome() {
    this.clearTimer();
    this.view.set('home');
    this.setupForm.reset({ mode: 'practice' });
    this.selectedSubject.set(null);
    this.testResult.set(null);
  }
}

