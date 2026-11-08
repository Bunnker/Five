// Fixed SQL projection for queries that alias daily_outfit_uses as "usage".
// Legacy rows omit audience instead of guessing a channel from their images.
export const OUTFIT_USE_JSON = `jsonb_build_object(
  'useId',usage.use_id,'revision',usage.revision,'fortuneDate',usage.fortune_date::text,
  'draftId',usage.draft_id,'imageSlot',usage.image_slot,'planVersion',usage.plan_version,'assetId',usage.asset_id,
  'profileRevision',usage.profile_revision,'contentVersion',usage.content_version,'origin',usage.origin,
  'status',usage.status,'reason',usage.reason,'createdAt',usage.created_at,'updatedAt',usage.updated_at,'usedAt',usage.used_at)
  || CASE WHEN usage.audience_code='legacy' THEN '{}'::jsonb
    ELSE jsonb_build_object('audience',jsonb_build_object('code',usage.audience_code,'label',
      CASE usage.audience_code
        WHEN 'adult_women' THEN '成年女性'
        WHEN 'adult_men' THEN '成年男性'
        WHEN 'adult_unisex' THEN '成人通用'
        WHEN 'adult_general' THEN '成年通用'
      END)) END`;
