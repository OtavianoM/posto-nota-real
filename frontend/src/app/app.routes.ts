import { Routes } from '@angular/router';
import { RadarPageComponent } from './pages/radar-page/radar-page.component';

export const routes: Routes = [
  { path: '', component: RadarPageComponent },
  { path: '**', redirectTo: '' }
];
