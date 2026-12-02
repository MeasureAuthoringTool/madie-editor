import {
  CustomCqlCode,
  TerminologyServiceApi,
} from "../api/useTerminologyServiceApi";
import CqlResult from "@madie/cql-antlr-parser/dist/src/dto/CqlResult";
import { CqlAntlr } from "@madie/cql-antlr-parser/dist/src";
import ValidateCustomCqlCodes, {
  getCustomCqlCodes,
  validateAccessModifierErrors,
  mapCodeSystemErrorsToTranslationErrors,
  validateCodeSystemMapping,
  getCodeMappingCandidates,
  mapMappingErrorsToTranslationErrors,
} from "../validations/codesystemValidation";
import TranslateCql from "../validations/elmTranslateValidation";
import GetValueSetErrors from "../validations/valuesetValidation";
import {
  ElmTranslation,
  ElmTranslationError,
  ElmTranslationExternalError,
} from "../api/TranslatedElmModels";
import { FhirElmTranslationServiceApi } from "../api/useFhirElmTranslationServiceApi";
import { QdmElmTranslationServiceApi } from "../api/useQdmElmTranslationServiceApi";

export interface ValidationResult {
  translation: ElmTranslation;
  errors: ElmTranslationError[];
  externalErrors: ElmTranslationExternalError[];
}

export const getAllErrors = async (
  cql: string,
  checkContext: boolean,
  terminologyServiceApi: TerminologyServiceApi,
  qdmApi: QdmElmTranslationServiceApi,
  fhirApi: FhirElmTranslationServiceApi,
  model: string
): Promise<ValidationResult> => {
  if (cql && cql.trim().length > 0) {
    const cqlResult: CqlResult = new CqlAntlr(cql).parse();
    const customCqlCodes: CustomCqlCode[] = getCustomCqlCodes(cql, cqlResult);
    const isLoggedInUMLS = await terminologyServiceApi.checkLogin();
    const candidates = getCodeMappingCandidates(cqlResult);
    const [validatedCodes, translationResults, valuesetsErrors, mappingErrors] =
      await Promise.all([
        ValidateCustomCqlCodes(
          customCqlCodes,
          isLoggedInUMLS.valueOf(),
          cqlResult?.usings[0]?.name,
          terminologyServiceApi
        ),

        TranslateCql(
          cql,
          cqlResult?.usings[0]?.name,
          checkContext,
          qdmApi,
          fhirApi
        ),
        GetValueSetErrors(
          cqlResult.valueSets,
          isLoggedInUMLS.valueOf(),
          cqlResult?.usings[0]?.name,
          terminologyServiceApi
        ),
        validateCodeSystemMapping(
          candidates.map((c) => c.name),
          model,
          terminologyServiceApi
        ),
      ]);
    const codeSystemCqlErrors =
      mapCodeSystemErrorsToTranslationErrors(validatedCodes);

    const mappingErrorsCqlErrors = mapMappingErrorsToTranslationErrors(
      mappingErrors,
      candidates
    );

    let allErrorsArray: ElmTranslationError[] =
      updateErrorTypeForTranslationErrors(translationResults);

    // returning errors if the definitions have access modifiers
    const accessModifierCqlErrors: ElmTranslationError[] =
      validateAccessModifierErrors(cqlResult.expressionDefinitions);

    codeSystemCqlErrors.forEach((codeError) => {
      allErrorsArray.push(codeError);
    });

    mappingErrorsCqlErrors.forEach((mappingError) => {
      allErrorsArray.push(mappingError);
    });

    if (valuesetsErrors && valuesetsErrors.length > 0) {
      valuesetsErrors.map((valueSet) => {
        allErrorsArray.push(valueSet);
      });
    }

    if (accessModifierCqlErrors && accessModifierCqlErrors.length > 0) {
      accessModifierCqlErrors.map((modifierError) =>
        allErrorsArray.push(modifierError)
      );
    }
    return {
      externalErrors: translationResults?.externalErrors,
      translation: translationResults,
      errors: allErrorsArray,
    };
  }
  return null;
};

const updateErrorTypeForTranslationErrors = (
  translationResults: ElmTranslation
): ElmTranslationError[] => {
  let allErrorsArray: ElmTranslationError[] = [];

  if (translationResults.errorExceptions) {
    allErrorsArray = translationResults.errorExceptions;
  }
  allErrorsArray.forEach((error) => {
    error.errorType = "ELM";
  });
  return allErrorsArray.map((item) => {
    const match = item.message?.match(/Library resource (.+?) version 'null'/);
    if (match && match[1]) {
      return {
        ...item,
        message: `include ${match[1]} statement is missing version. Please add a version to the include.`,
      };
    }
    return item;
  });
};
