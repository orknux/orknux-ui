import { graphql } from './client';

/** One browser switched on for push. */
export interface PushDevice {
  id: string;
  endpoint: string;
  label: string | null;
  createdAt: string;
  lastSentAt: string | null;
}

export async function fetchPushPublicKey(): Promise<string> {
  return (await graphql<{ pushPublicKey: string }>('query { pushPublicKey }')).pushPublicKey;
}

export async function fetchMyPushDevices(): Promise<PushDevice[]> {
  return (await graphql<{ myPushDevices: PushDevice[] }>('query { myPushDevices { id endpoint label createdAt lastSentAt } }')).myPushDevices;
}

export async function addPushDevice(endpoint: string, p256dh: string, auth: string, label: string | null): Promise<PushDevice> {
  const data = await graphql<{ addPushDevice: PushDevice }>(
    `mutation AddPushDevice($endpoint: String!, $p256dh: String!, $auth: String!, $label: String) {
       addPushDevice(endpoint: $endpoint, p256dh: $p256dh, auth: $auth, label: $label) { id endpoint label createdAt lastSentAt }
     }`,
    { endpoint, p256dh, auth, label },
  );
  return data.addPushDevice;
}

export async function removePushDevice(id: string): Promise<boolean> {
  return (await graphql<{ removePushDevice: boolean }>('mutation($id: ID!) { removePushDevice(id: $id) }', { id })).removePushDevice;
}

export async function testPush(): Promise<number> {
  return (await graphql<{ testPush: number }>('mutation { testPush }')).testPush;
}
