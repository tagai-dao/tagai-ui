<script setup lang="ts">
import {applyPureReactInVue} from "veaury";
import LoginWithOAuth from "@/react_app/LoginWithOAuth.jsx";
import LoginWithEmail from "@/react_app/LoginWithEmail.jsx";

defineProps<{ pokemon?: boolean; desktop?: boolean }>();

const ReactLoginWithOAuth = applyPureReactInVue(LoginWithOAuth);
const ReactLoginWithEmail = applyPureReactInVue(LoginWithEmail);
</script>

<template>
  <div class="flex flex-col justify-center min-h-[240px] py-6 px-4">
    <div class="flex flex-col gap-y-[48px]">
      <div class="flex items-center gap-8 justify-center">
        <img class="w-12 min-w-12 object-center object-contain" src="~@/assets/logo.png" alt="">
        <img class="w-10 min-w-10 object-center object-contain" src="~@/assets/icons/icon-login-arrow.svg" alt="">
        <img class="w-8 min-w-8 object-center object-contain" src="~@/assets/icons/icon-x.svg" alt="">
      </div>
      <div class="flex flex-col gap-2">
        <!-- <div>{{$t('loginView.authTwitterTip')}}</div> -->
        <div class="">
          <!-- <el-checkbox :label="$t('loginView.authLikeTip')" v-model="authLike" />
          <el-checkbox :label="$t('loginView.authPostTip')" v-model="authPost" /> -->
        </div>
        <ReactLoginWithOAuth :pokemon="pokemon" :desktop="desktop"/>
        <ReactLoginWithOAuth v-if="!pokemon" provider="google" :label="$t('loginView.loginWithGoogle')"/>
        <div class="flex gap-3 items-center my-4 px-4">
          <div class="flex-1 h-[0.5px] bg-grey-light-hover"></div>
          <span class="text-center text-gray-500 ">{{ $t('or') }}</span>
          <div class="flex-1 h-[0.5px] bg-grey-light-hover"></div>
        </div>
        <ReactLoginWithEmail/>
      </div>

      <div class="text-lg text-center text-grey-normal text-weight-bold flex justify-center items-center gap-2">
        Protected by
        <img class="w-22 h-5" src="~@/assets/icons/privy-logo.png" alt="">
      </div>
    </div>
  </div>
</template>

<style scoped>

</style>
