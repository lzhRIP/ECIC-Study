import { createHubCollection } from './hubCollection';
import { subscribeSessionIdentity } from './identitySession';
import * as hubApi from '@/services/hubApi';

export const hubCollection = createHubCollection(hubApi, {
  storage: {
    getItem: (key) => window.localStorage.getItem(key),
    setItem: (key, value) => window.localStorage.setItem(key, value),
    removeItem: (key) => window.localStorage.removeItem(key),
  },
});

subscribeSessionIdentity(hubCollection.setIdentity);
