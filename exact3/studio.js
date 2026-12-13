import { session } from './session';
import { presenter } from './dom';
import { answer, draw } from '../studio/app';
import { element } from '../studio/modules/web/index';
const app = await (await fetch('/contract.json')).json();
session(app, 'Studio', answer, presenter(app, draw, element));
