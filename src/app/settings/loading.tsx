import { Bone, SkeletonScreen } from '../Skeleton.tsx';

export default function Loading() {
  return (
    <SkeletonScreen label="settings" back="/">
      <Bone h={120} style={{ borderRadius: 14 }} />
      <Bone h={160} style={{ borderRadius: 14 }} />
      <Bone h={200} style={{ borderRadius: 14 }} />
    </SkeletonScreen>
  );
}
